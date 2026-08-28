# Letting the management API mint IAM users, safely.
#
# Live-mode AWS tokens need a real IAM user per token, which means the
# management Lambda needs iam:CreateUser. That is a genuinely dangerous
# permission — unconstrained, it is a privilege-escalation primitive: create a
# user, attach AdministratorAccess, done.
#
# Three constraints make it safe:
#   1. Path scoping — it can only touch users under /tripwire-canary/.
#   2. A mandatory permissions boundary — CreateUser is denied unless the new
#      user carries the deny-all boundary below, so a created canary can never
#      do anything, whatever policies are later attached to it.
#   3. No policy-attachment permissions at all — it cannot grant anything to
#      anyone, including itself.
#
# Enable this only in the dedicated honeypot account.

resource "aws_iam_policy" "canary_boundary" {
  count       = var.enable_cloudtrail_ingest ? 1 : 0
  name        = "${local.name}-canary-deny-all"
  description = "Permissions boundary for honeytoken IAM users: denies everything."

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid      = "DenyEverything"
      Effect   = "Deny"
      Action   = "*"
      Resource = "*"
    }]
  })
}

data "aws_iam_policy_document" "manage_canary_users" {
  count = var.enable_cloudtrail_ingest ? 1 : 0

  statement {
    sid    = "CreateBoundedCanaryUsersOnly"
    effect = "Allow"
    actions = [
      "iam:CreateUser",
      "iam:TagUser",
    ]
    resources = ["arn:aws:iam::${local.account_id}:user/tripwire-canary/*"]

    # Without this condition the statement above is a privilege escalation.
    condition {
      test     = "StringEquals"
      variable = "iam:PermissionsBoundary"
      values   = [aws_iam_policy.canary_boundary[0].arn]
    }
  }

  statement {
    sid    = "ManageCanaryKeys"
    effect = "Allow"
    actions = [
      "iam:CreateAccessKey",
      "iam:DeleteAccessKey",
      "iam:ListAccessKeys",
      "iam:DeleteUser",
      "iam:GetUser",
    ]
    resources = ["arn:aws:iam::${local.account_id}:user/tripwire-canary/*"]
  }
}

resource "aws_iam_role_policy" "management_canary_users" {
  count  = var.enable_cloudtrail_ingest ? 1 : 0
  name   = "canary-users"
  role   = aws_iam_role.management.id
  policy = data.aws_iam_policy_document.manage_canary_users[0].json
}
