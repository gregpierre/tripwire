# Two separate HTTP APIs, not one API with two routes.
#
# The listener API is public by definition — that's the product. The
# management API is not, and giving it its own endpoint means an attacker who
# finds a token URL has learned nothing about where the dashboard API lives.

resource "aws_apigatewayv2_api" "listener" {
  name          = "${local.name}-listener"
  protocol_type = "HTTP"
  description   = "Public honeytoken listeners"

  # No CORS: browsers are never supposed to script against this, and every
  # legitimate trigger is a plain navigation, image load or CLI request.
}

resource "aws_apigatewayv2_integration" "listener" {
  api_id                 = aws_apigatewayv2_api.listener.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.listener.invoke_arn
  payload_format_version = "2.0"
  timeout_milliseconds   = 10000
}

resource "aws_apigatewayv2_route" "listener" {
  api_id    = aws_apigatewayv2_api.listener.id
  route_key = "$default"
  target    = "integrations/${aws_apigatewayv2_integration.listener.id}"
}

resource "aws_cloudwatch_log_group" "listener_access" {
  name              = "/aws/apigateway/${local.name}-listener"
  retention_in_days = var.log_retention_days
  kms_key_id        = aws_kms_key.tripwire.arn
}

resource "aws_apigatewayv2_stage" "listener" {
  api_id      = aws_apigatewayv2_api.listener.id
  name        = "$default"
  auto_deploy = true

  default_route_settings {
    # The real rate limit. The in-process limiter in the app is per-container
    # and can only ever be a second line.
    throttling_rate_limit    = var.listener_throttle_rate
    throttling_burst_limit   = var.listener_throttle_burst
    detailed_metrics_enabled = true
  }

  access_log_settings {
    destination_arn = aws_cloudwatch_log_group.listener_access.arn
    # A second, independent record of every hit. If someone tampers with the
    # events table, these logs are the corroborating evidence.
    format = jsonencode({
      requestId   = "$context.requestId"
      ip          = "$context.identity.sourceIp"
      requestTime = "$context.requestTime"
      method      = "$context.httpMethod"
      path        = "$context.path"
      status      = "$context.status"
      userAgent   = "$context.identity.userAgent"
      latency     = "$context.responseLatency"
    })
  }
}

resource "aws_lambda_permission" "listener" {
  statement_id  = "AllowListenerApiGateway"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.listener.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.listener.execution_arn}/*/*"
}

# --- management API -------------------------------------------------------

resource "aws_apigatewayv2_api" "management" {
  name          = "${local.name}-management"
  protocol_type = "HTTP"
  description   = "Authenticated dashboard API"

  cors_configuration {
    allow_origins = var.cors_origins
    allow_methods = ["GET", "POST", "PATCH", "DELETE", "OPTIONS"]
    allow_headers = ["authorization", "content-type"]
    max_age       = 600
  }
}

resource "aws_apigatewayv2_integration" "management" {
  api_id                 = aws_apigatewayv2_api.management.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.management.invoke_arn
  payload_format_version = "2.0"
  timeout_milliseconds   = 20000
}

resource "aws_apigatewayv2_route" "management" {
  api_id    = aws_apigatewayv2_api.management.id
  route_key = "$default"
  target    = "integrations/${aws_apigatewayv2_integration.management.id}"
}

resource "aws_cloudwatch_log_group" "management_access" {
  name              = "/aws/apigateway/${local.name}-management"
  retention_in_days = var.log_retention_days
  kms_key_id        = aws_kms_key.tripwire.arn
}

resource "aws_apigatewayv2_stage" "management" {
  api_id      = aws_apigatewayv2_api.management.id
  name        = "$default"
  auto_deploy = true

  default_route_settings {
    throttling_rate_limit    = 20
    throttling_burst_limit   = 40
    detailed_metrics_enabled = true
  }

  access_log_settings {
    destination_arn = aws_cloudwatch_log_group.management_access.arn
    format = jsonencode({
      requestId   = "$context.requestId"
      ip          = "$context.identity.sourceIp"
      requestTime = "$context.requestTime"
      method      = "$context.httpMethod"
      path        = "$context.path"
      status      = "$context.status"
    })
  }
}

resource "aws_lambda_permission" "management" {
  statement_id  = "AllowManagementApiGateway"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.management.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.management.execution_arn}/*/*"
}
