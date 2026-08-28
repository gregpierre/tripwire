# Alarms on the detector itself.
#
# A honeytoken platform that has silently stopped working is worse than not
# having one: you believe you're covered. These alarms watch the parts whose
# failure would be invisible — alerts piling up undelivered, the listener
# erroring, the CloudTrail forwarder dropping records.

resource "aws_sns_topic" "ops" {
  name              = "${local.name}-ops"
  kms_master_key_id = aws_kms_key.tripwire.arn
}

resource "aws_sns_topic_subscription" "ops_email" {
  count     = var.alarm_email == "" ? 0 : 1
  topic_arn = aws_sns_topic.ops.arn
  protocol  = "email"
  endpoint  = var.alarm_email
}

resource "aws_cloudwatch_metric_alarm" "alerts_dlq_not_empty" {
  alarm_name          = "${local.name}-alerts-dlq-not-empty"
  alarm_description   = "Alerts failed delivery three times and are sitting in the DLQ. Someone should have been paged and wasn't."
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateNumberOfMessagesVisible"
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"

  dimensions    = { QueueName = aws_sqs_queue.alerts_dlq.name }
  alarm_actions = [aws_sns_topic.ops.arn]
  ok_actions    = [aws_sns_topic.ops.arn]
}

resource "aws_cloudwatch_metric_alarm" "alerts_backlog" {
  alarm_name          = "${local.name}-alerts-backlog"
  alarm_description   = "Alerts are queued but not being delivered — the notifier is down or throttled."
  namespace           = "AWS/SQS"
  metric_name         = "ApproximateAgeOfOldestMessage"
  statistic           = "Maximum"
  period              = 60
  evaluation_periods  = 2
  threshold           = 120 # two minutes late is already a bad alert
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"

  dimensions    = { QueueName = aws_sqs_queue.alerts.name }
  alarm_actions = [aws_sns_topic.ops.arn]
}

resource "aws_cloudwatch_metric_alarm" "listener_errors" {
  alarm_name          = "${local.name}-listener-errors"
  alarm_description   = "The listener is erroring. Triggers may be going unrecorded."
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 5
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"

  dimensions    = { FunctionName = aws_lambda_function.listener.function_name }
  alarm_actions = [aws_sns_topic.ops.arn]
}

resource "aws_cloudwatch_metric_alarm" "listener_throttled" {
  alarm_name          = "${local.name}-listener-throttled"
  alarm_description   = "The listener hit its concurrency cap — triggers are being dropped at the door."
  namespace           = "AWS/Lambda"
  metric_name         = "Throttles"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"

  dimensions    = { FunctionName = aws_lambda_function.listener.function_name }
  alarm_actions = [aws_sns_topic.ops.arn]
}

resource "aws_cloudwatch_metric_alarm" "forwarder_errors" {
  count               = var.enable_cloudtrail_ingest ? 1 : 0
  alarm_name          = "${local.name}-cloudtrail-forwarder-errors"
  alarm_description   = "CloudTrail records are failing to reach the ingest endpoint — AWS key tokens are effectively disarmed."
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 0
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"

  dimensions    = { FunctionName = aws_lambda_function.cloudtrail_forwarder[0].function_name }
  alarm_actions = [aws_sns_topic.ops.arn]
}
