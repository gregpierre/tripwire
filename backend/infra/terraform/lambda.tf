# Three functions from one deployment package (built by scripts/build_lambda.sh),
# differing only in handler and TRIPWIRE_APP_MODE. Same code everywhere means
# the local dev server and production can't drift apart.

locals {
  common_env = {
    TRIPWIRE_ENV                   = var.environment
    TRIPWIRE_STORE                 = "dynamodb"
    TRIPWIRE_DDB_TABLE             = aws_dynamodb_table.tripwire.name
    TRIPWIRE_LISTENER_BASE_URL     = var.listener_base_url
    TRIPWIRE_CANARY_DOMAIN         = var.canary_domain
    TRIPWIRE_DASHBOARD_URL         = var.dashboard_url
    TRIPWIRE_SIGNING_KEY_SSM_PARAM = aws_ssm_parameter.signing_key.name
    TRIPWIRE_GEOIP_PROVIDER        = var.geoip_provider
    TRIPWIRE_TRUSTED_PROXY_HOPS    = tostring(var.trusted_proxy_hops)
    TRIPWIRE_ALERT_MIN_SEVERITY    = tostring(var.alert_min_severity)
    TRIPWIRE_ALERT_COOLDOWN        = tostring(var.alert_cooldown_seconds)
    TRIPWIRE_ALERT_FROM_EMAIL      = var.alert_from_email
    TRIPWIRE_COGNITO_USER_POOL_ID  = var.cognito_user_pool_id
    TRIPWIRE_COGNITO_CLIENT_ID     = var.cognito_client_id
    TRIPWIRE_CORS_ORIGINS          = join(",", var.cors_origins)
  }
}

resource "aws_cloudwatch_log_group" "listener" {
  name              = "/aws/lambda/${local.name}-listener"
  retention_in_days = var.log_retention_days
  kms_key_id        = aws_kms_key.tripwire.arn
}

resource "aws_cloudwatch_log_group" "management" {
  name              = "/aws/lambda/${local.name}-management"
  retention_in_days = var.log_retention_days
  kms_key_id        = aws_kms_key.tripwire.arn
}

resource "aws_cloudwatch_log_group" "notifier" {
  name              = "/aws/lambda/${local.name}-notifier"
  retention_in_days = var.log_retention_days
  kms_key_id        = aws_kms_key.tripwire.arn
}

resource "aws_lambda_function" "listener" {
  function_name    = "${local.name}-listener"
  role             = aws_iam_role.listener.arn
  handler          = "backend.lambda_handler.handler"
  runtime          = "python3.12"
  filename         = var.lambda_zip_path
  source_code_hash = filebase64sha256(var.lambda_zip_path)

  # A honeytoken hit must be recorded before the attacker's client gives up.
  timeout     = 10
  memory_size = 512

  environment {
    variables = merge(local.common_env, {
      TRIPWIRE_APP_MODE        = "listener"
      TRIPWIRE_ALERT_QUEUE_URL = aws_sqs_queue.alerts.id
    })
  }

  # Keeps a warm container around so the first trigger of the day isn't the
  # slow one. Cheap at this concurrency.
  #
  # Set to -1 (no reservation) on accounts that cannot afford one. A new AWS
  # account has a total concurrency limit of 10 and AWS refuses to let the
  # unreserved pool drop below 10, so ANY reservation fails there. Note this
  # does not widen the blast radius on such an account: the account-wide cap of
  # 10 is stricter than the 20 requested here. Raise the quota, then set
  # listener_reserved_concurrency = 20 to get the guarantee back.
  reserved_concurrent_executions = var.listener_reserved_concurrency

  depends_on = [aws_cloudwatch_log_group.listener]
}

resource "aws_lambda_function" "management" {
  function_name    = "${local.name}-management"
  role             = aws_iam_role.management.arn
  handler          = "backend.lambda_handler.handler"
  runtime          = "python3.12"
  filename         = var.lambda_zip_path
  source_code_hash = filebase64sha256(var.lambda_zip_path)
  timeout          = 20
  memory_size      = 512

  environment {
    variables = merge(local.common_env, { TRIPWIRE_APP_MODE = "management" })
  }

  depends_on = [aws_cloudwatch_log_group.management]
}

resource "aws_lambda_function" "notifier" {
  function_name    = "${local.name}-notifier"
  role             = aws_iam_role.notifier.arn
  handler          = "backend.notifier_handler.handler"
  runtime          = "python3.12"
  filename         = var.lambda_zip_path
  source_code_hash = filebase64sha256(var.lambda_zip_path)

  # Long enough for three retries against a slow Slack/SES, short enough to
  # stay under the queue's visibility timeout.
  timeout     = 45
  memory_size = 256

  environment {
    variables = merge(local.common_env, { TRIPWIRE_APP_MODE = "management" })
  }

  depends_on = [aws_cloudwatch_log_group.notifier]
}

resource "aws_lambda_event_source_mapping" "alerts" {
  event_source_arn = aws_sqs_queue.alerts.arn
  function_name    = aws_lambda_function.notifier.arn
  batch_size       = 5
  # Don't sit on an alert waiting for a full batch.
  maximum_batching_window_in_seconds = 0
  # Lets the handler fail one message without replaying the whole batch.
  function_response_types = ["ReportBatchItemFailures"]
}
