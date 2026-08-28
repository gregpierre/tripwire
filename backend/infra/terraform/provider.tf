provider "aws" {
  region = var.region

  default_tags {
    tags = {
      Project     = "tripwire"
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}

data "aws_caller_identity" "current" {}
data "aws_region" "current" {}

locals {
  name       = "tripwire-${var.environment}"
  account_id = data.aws_caller_identity.current.account_id
  # Everything the Lambdas are allowed to touch is derived from these, so a
  # typo produces a broken deploy rather than a wildcard permission.
  table_arn = aws_dynamodb_table.tripwire.arn
  gsi_arn   = "${aws_dynamodb_table.tripwire.arn}/index/gsi1"
}
