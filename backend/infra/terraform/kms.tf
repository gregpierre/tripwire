# One customer-managed key for the table, the queue and the signing-key
# parameter. Customer-managed rather than AWS-managed so the key policy is
# ours to read and audit, and so key use shows up in CloudTrail.

resource "aws_kms_key" "tripwire" {
  description             = "${local.name} data at rest"
  enable_key_rotation     = true
  deletion_window_in_days = 30

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "AllowAccountAdmin"
        Effect    = "Allow"
        Principal = { AWS = "arn:aws:iam::${local.account_id}:root" }
        Action    = "kms:*"
        Resource  = "*"
      },
      {
        Sid       = "AllowServiceUse"
        Effect    = "Allow"
        Principal = { Service = ["dynamodb.amazonaws.com", "sqs.amazonaws.com", "logs.${var.region}.amazonaws.com"] }
        Action    = ["kms:Decrypt", "kms:GenerateDataKey*", "kms:Encrypt", "kms:DescribeKey"]
        Resource  = "*"
      }
    ]
  })
}

resource "aws_kms_alias" "tripwire" {
  name          = "alias/${local.name}"
  target_key_id = aws_kms_key.tripwire.key_id
}

# The HMAC root key for ingest signatures and outbound webhooks. Terraform
# generates it once and never prints it; the Lambdas read it at cold start.
resource "random_password" "signing_key" {
  length  = 64
  special = false
}

resource "aws_ssm_parameter" "signing_key" {
  name        = "/${local.name}/signing-key"
  description = "HMAC root key for ingest signatures and outbound webhooks"
  type        = "SecureString"
  key_id      = aws_kms_key.tripwire.arn
  value       = random_password.signing_key.result

  lifecycle {
    # Rotating this invalidates every fake_endpoint token's ingest secret, so
    # it is a deliberate act, not a side effect of an unrelated apply.
    ignore_changes = [value]
  }
}
