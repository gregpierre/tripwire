# Makes aws_keys tokens actually work.
#
# A canary IAM key is only detectable because the account that owns it logs
# every attempt to use it. This file turns that on: a trail over management
# events, an EventBridge rule that catches each API call, and a forwarder that
# signs the record and posts it to the ingest endpoint.
#
# Deploy this in a DEDICATED, EMPTY AWS ACCOUNT. Two reasons, both important:
#   1. Signal. In an empty account, every API call is either you or an
#      intruder. In your production account it is buried under a million
#      legitimate calls.
#   2. Blast radius. The management role here can mint IAM users. That is a
#      power you do not want anywhere near your real workloads.

resource "aws_s3_bucket" "cloudtrail" {
  count         = var.enable_cloudtrail_ingest ? 1 : 0
  bucket        = "${local.name}-cloudtrail-${local.account_id}"
  force_destroy = false
}

resource "aws_s3_bucket_public_access_block" "cloudtrail" {
  count                   = var.enable_cloudtrail_ingest ? 1 : 0
  bucket                  = aws_s3_bucket.cloudtrail[0].id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "cloudtrail" {
  count  = var.enable_cloudtrail_ingest ? 1 : 0
  bucket = aws_s3_bucket.cloudtrail[0].id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_versioning" "cloudtrail" {
  count  = var.enable_cloudtrail_ingest ? 1 : 0
  bucket = aws_s3_bucket.cloudtrail[0].id

  versioning_configuration {
    status = "Enabled"
  }
}

data "aws_iam_policy_document" "cloudtrail_bucket" {
  count = var.enable_cloudtrail_ingest ? 1 : 0

  statement {
    sid    = "AWSCloudTrailAclCheck"
    effect = "Allow"
    principals {
      type        = "Service"
      identifiers = ["cloudtrail.amazonaws.com"]
    }
    actions   = ["s3:GetBucketAcl"]
    resources = [aws_s3_bucket.cloudtrail[0].arn]
  }

  statement {
    sid    = "AWSCloudTrailWrite"
    effect = "Allow"
    principals {
      type        = "Service"
      identifiers = ["cloudtrail.amazonaws.com"]
    }
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.cloudtrail[0].arn}/AWSLogs/${local.account_id}/*"]
    condition {
      test     = "StringEquals"
      variable = "s3:x-amz-acl"
      values   = ["bucket-owner-full-control"]
    }
  }

  statement {
    sid    = "DenyUnencryptedTransport"
    effect = "Deny"
    principals {
      type        = "*"
      identifiers = ["*"]
    }
    actions   = ["s3:*"]
    resources = [aws_s3_bucket.cloudtrail[0].arn, "${aws_s3_bucket.cloudtrail[0].arn}/*"]
    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "cloudtrail" {
  count  = var.enable_cloudtrail_ingest ? 1 : 0
  bucket = aws_s3_bucket.cloudtrail[0].id
  policy = data.aws_iam_policy_document.cloudtrail_bucket[0].json
}

resource "aws_cloudtrail" "honeypot" {
  count                         = var.enable_cloudtrail_ingest ? 1 : 0
  name                          = "${local.name}-honeypot"
  s3_bucket_name                = aws_s3_bucket.cloudtrail[0].id
  include_global_service_events = true # STS and IAM calls are global
  is_multi_region_trail         = true # an attacker will not politely use us-east-1
  enable_log_file_validation    = true # this is evidence; make tampering detectable

  depends_on = [aws_s3_bucket_policy.cloudtrail]
}

# --- forwarder ------------------------------------------------------------

data "archive_file" "cloudtrail_forwarder" {
  count       = var.enable_cloudtrail_ingest ? 1 : 0
  type        = "zip"
  source_file = "${path.module}/../forwarders/cloudtrail_forwarder.py"
  output_path = "${path.module}/.build/cloudtrail_forwarder.zip"
}

resource "aws_cloudwatch_log_group" "cloudtrail_forwarder" {
  count             = var.enable_cloudtrail_ingest ? 1 : 0
  name              = "/aws/lambda/${local.name}-cloudtrail-forwarder"
  retention_in_days = var.log_retention_days
  kms_key_id        = aws_kms_key.tripwire.arn
}

resource "aws_lambda_function" "cloudtrail_forwarder" {
  count            = var.enable_cloudtrail_ingest ? 1 : 0
  function_name    = "${local.name}-cloudtrail-forwarder"
  role             = aws_iam_role.cloudtrail_forwarder[0].arn
  handler          = "cloudtrail_forwarder.handler"
  runtime          = "python3.12"
  filename         = data.archive_file.cloudtrail_forwarder[0].output_path
  source_code_hash = data.archive_file.cloudtrail_forwarder[0].output_base64sha256
  timeout          = 15
  memory_size      = 128

  environment {
    variables = {
      TRIPWIRE_INGEST_URL            = "${var.listener_base_url}/ingest/cloudtrail"
      TRIPWIRE_SIGNING_KEY_SSM_PARAM = aws_ssm_parameter.signing_key.name
    }
  }

  depends_on = [aws_cloudwatch_log_group.cloudtrail_forwarder]
}

# Every API call in this account. In a dedicated honeypot account that volume
# is close to zero, and the backend drops anything whose access key isn't a
# token — so the filtering that matters happens where the token list lives,
# not here.
resource "aws_cloudwatch_event_rule" "cloudtrail_api_calls" {
  count       = var.enable_cloudtrail_ingest ? 1 : 0
  name        = "${local.name}-api-calls"
  description = "Forward CloudTrail API calls to the TripWire ingest endpoint"

  event_pattern = jsonencode({
    source = ["aws.sts", "aws.s3", "aws.ec2", "aws.iam", "aws.secretsmanager",
    "aws.dynamodb", "aws.lambda", "aws.ssm", "aws.rds", "aws.kms"]
    detail-type = ["AWS API Call via CloudTrail"]
    detail = {
      userIdentity = {
        # Only calls made with a long-lived access key can carry a canary key
        # id; role-session and service-principal calls never can.
        accessKeyId = [{ prefix = "AKIA" }]
      }
    }
  })
}

resource "aws_cloudwatch_event_target" "cloudtrail_forwarder" {
  count     = var.enable_cloudtrail_ingest ? 1 : 0
  rule      = aws_cloudwatch_event_rule.cloudtrail_api_calls[0].name
  target_id = "forwarder"
  arn       = aws_lambda_function.cloudtrail_forwarder[0].arn

  retry_policy {
    maximum_event_age_in_seconds = 300 # a stale breach alert is nearly useless
    maximum_retry_attempts       = 4
  }

  dead_letter_config {
    arn = aws_sqs_queue.forwarder_dlq[0].arn
  }
}

resource "aws_sqs_queue" "forwarder_dlq" {
  count                     = var.enable_cloudtrail_ingest ? 1 : 0
  name                      = "${local.name}-forwarder-dlq"
  kms_master_key_id         = aws_kms_key.tripwire.arn
  message_retention_seconds = 1209600
}

resource "aws_sqs_queue_policy" "forwarder_dlq" {
  count     = var.enable_cloudtrail_ingest ? 1 : 0
  queue_url = aws_sqs_queue.forwarder_dlq[0].id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "events.amazonaws.com" }
      Action    = "sqs:SendMessage"
      Resource  = aws_sqs_queue.forwarder_dlq[0].arn
      Condition = {
        ArnEquals = { "aws:SourceArn" = aws_cloudwatch_event_rule.cloudtrail_api_calls[0].arn }
      }
    }]
  })
}

resource "aws_lambda_permission" "cloudtrail_forwarder" {
  count         = var.enable_cloudtrail_ingest ? 1 : 0
  statement_id  = "AllowEventBridge"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.cloudtrail_forwarder[0].function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.cloudtrail_api_calls[0].arn
}
