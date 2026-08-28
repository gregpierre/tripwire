output "listener_base_url" {
  description = <<-EOT
    Public listener origin. Set var.listener_base_url to this and apply again
    so generated tokens carry the right URL — until you do, every token points
    at an empty string.
  EOT
  value       = aws_apigatewayv2_api.listener.api_endpoint
}

output "management_api_url" {
  description = "Base URL for the dashboard's API calls."
  value       = aws_apigatewayv2_api.management.api_endpoint
}

output "dynamodb_table" {
  value = aws_dynamodb_table.tripwire.name
}

output "alerts_queue_url" {
  value = aws_sqs_queue.alerts.id
}

output "signing_key_parameter" {
  description = "SSM parameter holding the HMAC root key. Read by the Lambdas at cold start."
  value       = aws_ssm_parameter.signing_key.name
}

output "canary_boundary_arn" {
  description = "Set TRIPWIRE_AWS_TOKEN_MODE=live with this to provision real IAM canary keys."
  value       = var.enable_cloudtrail_ingest ? aws_iam_policy.canary_boundary[0].arn : null
}

output "ops_topic_arn" {
  description = "Alarms about the platform itself (not honeytoken alerts)."
  value       = aws_sns_topic.ops.arn
}

output "ingest_endpoints" {
  description = "HMAC-signed ingest endpoints. Secrets are derived per purpose from the signing key."
  value = {
    cloudtrail = "${aws_apigatewayv2_api.listener.api_endpoint}/ingest/cloudtrail"
    dns        = "${aws_apigatewayv2_api.listener.api_endpoint}/ingest/dns"
    email      = "${aws_apigatewayv2_api.listener.api_endpoint}/ingest/email"
  }
}
