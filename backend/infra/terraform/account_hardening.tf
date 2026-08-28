# Hardening the account the platform runs in.
#
# Building a detection tool on a sloppy account would be an odd look. None of
# this is exotic — it is the baseline any AWS account should have, expressed as
# code so it stays true.

resource "aws_s3_account_public_access_block" "this" {
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_iam_account_password_policy" "this" {
  minimum_password_length        = 16
  require_lowercase_characters   = true
  require_uppercase_characters   = true
  require_numbers                = true
  require_symbols                = true
  allow_users_to_change_password = true
  max_password_age               = 0 # forced rotation drives people to weaker passwords
  password_reuse_prevention      = 12
}

resource "aws_ebs_encryption_by_default" "this" {
  enabled = true
}

# An access analyzer for the account: flags any resource policy that grants
# access outside it. Cheap, and exactly the kind of drift that turns a private
# honeytoken store into a public one.
resource "aws_accessanalyzer_analyzer" "this" {
  analyzer_name = "${local.name}-external-access"
  type          = "ACCOUNT"
}
