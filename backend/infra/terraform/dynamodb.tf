# Single table, one GSI. See backend/storage/dynamo_store.py for the key
# layout — the access patterns were designed first and the table second.

resource "aws_dynamodb_table" "tripwire" {
  name         = local.name
  billing_mode = "PAY_PER_REQUEST" # honeytoken traffic is spiky and tiny
  hash_key     = "pk"
  range_key    = "sk"

  attribute {
    name = "pk"
    type = "S"
  }
  attribute {
    name = "sk"
    type = "S"
  }
  attribute {
    name = "gsi1pk"
    type = "S"
  }
  attribute {
    name = "gsi1sk"
    type = "S"
  }

  # Owner-scoped feeds: all tokens / all events / all channels for one user.
  global_secondary_index {
    name            = "gsi1"
    hash_key        = "gsi1pk"
    range_key       = "gsi1sk"
    projection_type = "ALL"
  }

  # Alert cooldown and dedup markers expire themselves.
  ttl {
    attribute_name = "ttl"
    enabled        = true
  }

  server_side_encryption {
    enabled     = true
    kms_key_arn = aws_kms_key.tripwire.arn
  }

  point_in_time_recovery {
    enabled = true
  }

  # This table is the evidence store for a breach investigation. Losing it to
  # a fat-fingered apply would be the worst possible day to find that out.
  deletion_protection_enabled = var.environment == "prod"

  lifecycle {
    prevent_destroy = false # set true once you have data you care about
  }
}
