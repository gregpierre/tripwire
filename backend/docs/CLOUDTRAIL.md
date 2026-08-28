# AWS key tokens: CloudTrail setup

Read `DETECTION_ENGINEERING.md § The AWS key problem` first. The summary: a
made-up `AKIA...` string is never logged anywhere, so it can never fire. To
detect use, the key must be real and the account that owns it must be logging.

## Use a dedicated, empty AWS account

Not your production account. Two reasons:

1. **Signal.** In an empty account, essentially every API call is either you or
   an intruder. In a production account the same call is buried under millions
   of legitimate ones.
2. **Blast radius.** This stack's management role can create IAM users. That
   power does not belong anywhere near real workloads, even constrained the
   way it is.

An AWS Organizations member account is ideal. A standalone account is fine.

## What gets deployed

`enable_cloudtrail_ingest = true` adds:

* a multi-region CloudTrail with global service events and log file
  validation, writing to a private, versioned, TLS-only S3 bucket
* an EventBridge rule matching `AWS API Call via CloudTrail` where
  `userIdentity.accessKeyId` starts with `AKIA`
* a forwarder Lambda that HMAC-signs each record and POSTs it to
  `/ingest/cloudtrail`, with a DLQ and a retry policy capped at 5 minutes —
  a stale breach alert is nearly useless
* the deny-all permissions boundary and the scoped `iam:CreateUser` policy

The filtering that matters happens in the backend, not in the rule: the
forwarder sends everything matching, and the backend drops any record whose
access key is not a token. That is on purpose — the honeypot account never
learns which keys are honeytokens or who they belong to, so compromising it
reveals nothing about who is being protected.

## Deploying

```bash
cd infra/terraform
cp terraform.tfvars.example terraform.tfvars   # set canary_domain
terraform init && terraform apply
```

First apply leaves `listener_base_url` empty, so set it from the output and
apply again — tokens generated before that point carry an empty base URL:

```bash
terraform output -raw listener_base_url
# put it in terraform.tfvars, then:
terraform apply
```

Then turn on live mode:

```bash
terraform output -raw canary_boundary_arn
```

Set on the management Lambda (or in `.env` locally):

```
TRIPWIRE_AWS_TOKEN_MODE=live
TRIPWIRE_CANARY_BOUNDARY_ARN=arn:aws:iam::<account>:policy/tripwire-<env>-canary-deny-all
```

The backend refuses to start in live mode without the boundary ARN. That check
exists because the failure it prevents — real IAM keys created with no cap —
is the worst thing this codebase could do.

## Verifying it works

Create an `aws_keys` token, then use it:

```bash
AWS_ACCESS_KEY_ID=<generated> \
AWS_SECRET_ACCESS_KEY=<generated> \
aws sts get-caller-identity
```

Expect `AccessDenied` (the boundary doing its job) and an alert within about a
minute — CloudTrail delivery to EventBridge is typically 30–90 seconds, which
is the floor on detection latency for this token type and is worth knowing
before you promise anyone "instant".

If nothing arrives, check in this order:

1. `aws logs tail /aws/lambda/tripwire-<env>-cloudtrail-forwarder --follow`
2. The forwarder DLQ — a non-empty DLQ means EventBridge could not deliver.
3. `curl` the ingest endpoint unsigned; a 401 confirms it is reachable and
   that signature verification is on.
4. Confirm `TRIPWIRE_SIGNING_KEY_SSM_PARAM` matches on both the forwarder and
   the listener. A signature mismatch looks exactly like a missing alert.

## Cost

At honeytoken volume this is a few dollars a month: CloudTrail's first
management-event trail is free, and the S3, Lambda, EventBridge and DynamoDB
usage all sit inside or near the free tier. The one thing to watch is
CloudTrail S3 storage if you enable data events — don't; management events are
what you need here.
