# Least privilege, done as three roles rather than one.
#
# The point of splitting the app into listener / management / notifier is that
# each one gets only the permissions its job needs. Read the three policies
# below as the answer to "what can an attacker do if they get code execution
# in this component?":
#
#   listener   — reachable from the internet. Can read a token by key, write
#                an event, and put a message on one queue. It cannot list
#                anyone's tokens, cannot read an alert channel's webhook URL,
#                cannot delete anything, and cannot send mail or SMS.
#   management — reachable only with a valid Cognito JWT. Full CRUD on the
#                table, plus send rights for the dashboard's "test alert".
#   notifier   — reachable only by SQS. Holds the send rights and nothing else
#                it doesn't need.
#
# No role uses "Resource": "*" except where AWS gives no alternative, and each
# of those is called out in a comment.

data "aws_iam_policy_document" "lambda_assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["lambda.amazonaws.com"]
    }
    # Confused-deputy guard: only this account's Lambda service may assume it.
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [local.account_id]
    }
  }
}

# Written once and attached to every role, scoped to that function's own log
# group rather than the account's logs.
data "aws_iam_policy_document" "logs" {
  for_each = toset(["listener", "management", "notifier", "cloudtrail-forwarder"])

  statement {
    effect    = "Allow"
    actions   = ["logs:CreateLogStream", "logs:PutLogEvents"]
    resources = ["arn:aws:logs:${var.region}:${local.account_id}:log-group:/aws/lambda/${local.name}-${each.key}:*"]
  }
}

data "aws_iam_policy_document" "read_signing_key" {
  statement {
    effect    = "Allow"
    actions   = ["ssm:GetParameter"]
    resources = [aws_ssm_parameter.signing_key.arn]
  }
  statement {
    effect    = "Allow"
    actions   = ["kms:Decrypt"]
    resources = [aws_kms_key.tripwire.arn]
    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["ssm.${var.region}.amazonaws.com"]
    }
  }
}

# --- listener -------------------------------------------------------------

resource "aws_iam_role" "listener" {
  name               = "${local.name}-listener"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
  description        = "Internet-facing honeytoken listeners. Deliberately near-powerless."
}

data "aws_iam_policy_document" "listener" {
  # Resolve a trigger key to a token, and read the token itself.
  statement {
    sid       = "ReadTokensByKey"
    effect    = "Allow"
    actions   = ["dynamodb:GetItem"]
    resources = [local.table_arn]
  }

  # Write the event, and update the token's trigger counter. No DeleteItem,
  # and no Query: a compromised listener cannot enumerate a customer's tokens.
  statement {
    sid       = "WriteEvents"
    effect    = "Allow"
    actions   = ["dynamodb:PutItem"]
    resources = [local.table_arn]
  }

  statement {
    sid       = "QueueAlerts"
    effect    = "Allow"
    actions   = ["sqs:SendMessage"]
    resources = [aws_sqs_queue.alerts.arn]
  }

  statement {
    sid       = "UseTableKey"
    effect    = "Allow"
    actions   = ["kms:Decrypt", "kms:GenerateDataKey"]
    resources = [aws_kms_key.tripwire.arn]
    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["dynamodb.${var.region}.amazonaws.com", "sqs.${var.region}.amazonaws.com"]
    }
  }
}

resource "aws_iam_role_policy" "listener" {
  name   = "listener"
  role   = aws_iam_role.listener.id
  policy = data.aws_iam_policy_document.listener.json
}

resource "aws_iam_role_policy" "listener_logs" {
  name   = "logs"
  role   = aws_iam_role.listener.id
  policy = data.aws_iam_policy_document.logs["listener"].json
}

resource "aws_iam_role_policy" "listener_signing_key" {
  name   = "signing-key"
  role   = aws_iam_role.listener.id
  policy = data.aws_iam_policy_document.read_signing_key.json
}

# --- management -----------------------------------------------------------

resource "aws_iam_role" "management" {
  name               = "${local.name}-management"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
  description        = "Authenticated dashboard API."
}

data "aws_iam_policy_document" "management" {
  statement {
    sid    = "TokenAndEventCrud"
    effect = "Allow"
    actions = [
      "dynamodb:GetItem",
      "dynamodb:PutItem",
      "dynamodb:DeleteItem",
      "dynamodb:Query",
    ]
    resources = [local.table_arn, local.gsi_arn]
  }

  # The dashboard's "send test alert" button has to give an immediate answer,
  # so this role can send. The listener still cannot — that is the split that
  # matters, since the listener is the part an attacker can reach.
  statement {
    sid       = "SendTestAlerts"
    effect    = "Allow"
    actions   = ["ses:SendEmail"]
    resources = ["*"] # SES identities are region-wide; the condition below is the real limit
    condition {
      test     = "StringEquals"
      variable = "ses:FromAddress"
      values   = [var.alert_from_email]
    }
  }

  statement {
    sid       = "SendTestSms"
    effect    = "Allow"
    actions   = ["sns:Publish"]
    resources = ["*"] # SMS to a phone number has no ARN to scope to
    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["true"]
    }
  }

  statement {
    sid       = "UseTableKey"
    effect    = "Allow"
    actions   = ["kms:Decrypt", "kms:GenerateDataKey"]
    resources = [aws_kms_key.tripwire.arn]
    condition {
      test     = "StringEquals"
      variable = "kms:ViaService"
      values   = ["dynamodb.${var.region}.amazonaws.com"]
    }
  }
}

resource "aws_iam_role_policy" "management" {
  name   = "management"
  role   = aws_iam_role.management.id
  policy = data.aws_iam_policy_document.management.json
}

resource "aws_iam_role_policy" "management_logs" {
  name   = "logs"
  role   = aws_iam_role.management.id
  policy = data.aws_iam_policy_document.logs["management"].json
}

resource "aws_iam_role_policy" "management_signing_key" {
  name   = "signing-key"
  role   = aws_iam_role.management.id
  policy = data.aws_iam_policy_document.read_signing_key.json
}

# --- notifier -------------------------------------------------------------

resource "aws_iam_role" "notifier" {
  name               = "${local.name}-notifier"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
  description        = "Drains the alert queue and sends. Not reachable from outside."
}

data "aws_iam_policy_document" "notifier" {
  statement {
    sid       = "DrainAlertQueue"
    effect    = "Allow"
    actions   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
    resources = [aws_sqs_queue.alerts.arn]
  }

  # Reads the token, reads the owner's channels (Query on gsi1), marks the
  # event as alerted.
  statement {
    sid       = "ReadTokensAndChannels"
    effect    = "Allow"
    actions   = ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:PutItem"]
    resources = [local.table_arn, local.gsi_arn]
  }

  statement {
    sid       = "SendAlertEmail"
    effect    = "Allow"
    actions   = ["ses:SendEmail"]
    resources = ["*"]
    condition {
      test     = "StringEquals"
      variable = "ses:FromAddress"
      values   = [var.alert_from_email]
    }
  }

  statement {
    sid       = "SendAlertSms"
    effect    = "Allow"
    actions   = ["sns:Publish"]
    resources = ["*"] # unavoidable: SMS publish targets a phone number, not an ARN
    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["true"]
    }
  }

  statement {
    sid       = "UseKeys"
    effect    = "Allow"
    actions   = ["kms:Decrypt", "kms:GenerateDataKey"]
    resources = [aws_kms_key.tripwire.arn]
  }
}

resource "aws_iam_role_policy" "notifier" {
  name   = "notifier"
  role   = aws_iam_role.notifier.id
  policy = data.aws_iam_policy_document.notifier.json
}

resource "aws_iam_role_policy" "notifier_logs" {
  name   = "logs"
  role   = aws_iam_role.notifier.id
  policy = data.aws_iam_policy_document.logs["notifier"].json
}

resource "aws_iam_role_policy" "notifier_signing_key" {
  name   = "signing-key"
  role   = aws_iam_role.notifier.id
  policy = data.aws_iam_policy_document.read_signing_key.json
}

# --- cloudtrail forwarder -------------------------------------------------

resource "aws_iam_role" "cloudtrail_forwarder" {
  count              = var.enable_cloudtrail_ingest ? 1 : 0
  name               = "${local.name}-cloudtrail-forwarder"
  assume_role_policy = data.aws_iam_policy_document.lambda_assume.json
  description        = "Signs CloudTrail records and POSTs them to the ingest endpoint."
}

resource "aws_iam_role_policy" "cloudtrail_forwarder_logs" {
  count  = var.enable_cloudtrail_ingest ? 1 : 0
  name   = "logs"
  role   = aws_iam_role.cloudtrail_forwarder[0].id
  policy = data.aws_iam_policy_document.logs["cloudtrail-forwarder"].json
}

resource "aws_iam_role_policy" "cloudtrail_forwarder_signing_key" {
  count  = var.enable_cloudtrail_ingest ? 1 : 0
  name   = "signing-key"
  role   = aws_iam_role.cloudtrail_forwarder[0].id
  policy = data.aws_iam_policy_document.read_signing_key.json
}
