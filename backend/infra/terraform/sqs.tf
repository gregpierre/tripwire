# Alerts are queued rather than sent inline, so the internet-facing listener
# needs no permission to send email or SMS. See docs/IAM.md.

resource "aws_sqs_queue" "alerts_dlq" {
  name                      = "${local.name}-alerts-dlq.fifo"
  fifo_queue                = true
  kms_master_key_id         = aws_kms_key.tripwire.arn
  message_retention_seconds = 1209600 # 14 days: long enough to notice and replay
}

resource "aws_sqs_queue" "alerts" {
  name                        = "${local.name}-alerts.fifo"
  fifo_queue                  = true
  content_based_deduplication = false # we supply our own dedup id (token+event)
  kms_master_key_id           = aws_kms_key.tripwire.arn

  # An alert is worthless if it arrives an hour late, so give up quickly and
  # park it in the DLQ where an alarm will notice.
  visibility_timeout_seconds = 60
  message_retention_seconds  = 3600

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.alerts_dlq.arn
    maxReceiveCount     = 3
  })
}

resource "aws_sqs_queue_policy" "alerts" {
  queue_url = aws_sqs_queue.alerts.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "OnlyTripWireListenerMaySend"
      Effect    = "Allow"
      Principal = { AWS = aws_iam_role.listener.arn }
      Action    = "sqs:SendMessage"
      Resource  = aws_sqs_queue.alerts.arn
    }]
  })
}
