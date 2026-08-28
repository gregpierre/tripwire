# IAM design

The short version: **three components, three roles, and the one an attacker
can reach is the one that can do almost nothing.**

Full policies are in `infra/terraform/iam.tf` and
`infra/terraform/iam_canary.tf`. This document is the reasoning.

## Why the app is split into three

It would be simpler to deploy one Lambda that serves everything. It would also
mean the internet-facing code path holds `ses:SendEmail`, `sns:Publish` and
full DynamoDB access — so a single deserialization bug in the listener would
be a bug that can enumerate every customer's honeytokens and send mail as us.

Splitting by exposure makes the blast radius match the reachability:

```
internet ──▶ listener Lambda ──▶ SQS ──▶ notifier Lambda ──▶ Slack / SES / SNS
                   │                          │
                   └──── DynamoDB ────────────┘
                              ▲
    Cognito JWT ──▶ management Lambda
```

The queue is not there for throughput — honeytoken volume is tiny. It is there
so the listener never needs permission to send anything.

## Role by role

### listener — internet-facing

| Action | Resource | Why |
|---|---|---|
| `dynamodb:GetItem` | table | resolve a trigger key to its token |
| `dynamodb:PutItem` | table | write the event, bump the token's counter |
| `sqs:SendMessage` | the alert queue only | hand off delivery |
| `ssm:GetParameter` | the signing key parameter only | verify ingest signatures |
| `kms:Decrypt` | the project key, `ViaService` DynamoDB/SQS/SSM | use the above |

Deliberately absent: `Query` (so it cannot enumerate tokens even with code
execution), `DeleteItem`, anything on SES or SNS, and any access to the GSI.

### management — behind a Cognito JWT

Full CRUD plus `Query` on the table and its index, `ses:SendEmail` conditioned
on `ses:FromAddress`, and `sns:Publish`. It can send because the dashboard's
"send test alert" button has to answer immediately; that is a deliberate
trade, and it applies to the authenticated component only.

In live AWS-token mode it also gets the constrained `iam:CreateUser` described
below.

### notifier — invokable only by SQS

Reads the token and the owner's channels, marks events as alerted, and sends.
Nothing outside AWS can invoke it: there is no function URL, no API Gateway
integration, and the only event source mapping is the queue.

### cloudtrail-forwarder — invokable only by EventBridge

Logs and the signing key. Nothing else — it talks to the ingest endpoint over
HTTPS like any other client.

## The `iam:CreateUser` problem

Live-mode AWS tokens need a real IAM user per token, so the management role
needs `iam:CreateUser`. Unconstrained, that is a privilege-escalation
primitive.

Three things make it safe, and all three are required:

1. **Path scoping.** The resource ARN is
   `arn:aws:iam::<account>:user/tripwire-canary/*`. No other user can be
   touched.
2. **A mandatory permissions boundary.** `iam:CreateUser` carries a condition
   on `iam:PermissionsBoundary` equal to the deny-all policy, so the API call
   *fails* unless the new user is created powerless. A canary user cannot be
   granted anything later, because the boundary caps it regardless of attached
   policies.
3. **No policy-attachment permissions at all.** The role has no
   `iam:AttachUserPolicy`, `iam:PutUserPolicy`, `iam:CreatePolicy` or
   `iam:DeleteUserPermissionsBoundary`. It cannot grant, and it cannot remove
   the cap.

`scripts/audit_canary_users.py` reconciles the IAM users under that path
against the token store and reports orphans, since deletion is intentionally
best-effort.

## Wildcards, and the two that remain

The policies avoid `Resource: "*"` except where AWS provides no alternative.
Both exceptions are commented in place:

* `ses:SendEmail` — SES identities are region-wide, so the resource is `*` and
  the `ses:FromAddress` condition is the real constraint.
* `sns:Publish` for SMS — publishing to a phone number has no ARN to scope to.
  Constrained only by `aws:SecureTransport`.

If SMS matters less to you than that wildcard does, drop the SMS channel type
and the statement with it.

## Account-level baseline

`infra/terraform/account_hardening.tf` sets the floor for the account the
platform runs in: S3 account-level public access block, a 16-character
password policy without forced rotation, EBS encryption by default, and an
IAM Access Analyzer for the account. None of it is exotic; the point is that
it is code, so it stays true.
