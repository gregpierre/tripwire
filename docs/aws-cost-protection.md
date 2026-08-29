# Cost protection — do this before `terraform apply`

The stack is cheap at rest (DynamoDB on-demand, Lambda, API Gateway HTTP API —
pennies a month with no traffic). The risk is not steady-state cost. It is that
**the listener endpoint is public by design**, and a public endpoint can be
hammered by someone who finds it. Terraform sets a throttle
(`listener_throttle_rate = 50/s`), which caps the blast radius, but 50 req/s
sustained for a month is still ~130M invocations.

A budget alert does not stop spending. It tells you it is happening. Set it up
first anyway — it costs nothing and takes two minutes.

---

## Option A: AWS Console (recommended — Budgets is free either way)

1. Sign in, go to **Billing and Cost Management → Budgets**.
2. **Create budget** → **Customize (advanced)** → **Cost budget**.
3. Period **Monthly**, type **Recurring**, **Fixed** amount.
4. Set the amount. For this stack **$10** is a reasonable ceiling — real usage
   should be well under $1/month, so $10 means "something is wrong," not
   "you're growing."
5. Name it `tripwire-monthly`.
6. Add **three** alert thresholds, not one:

   | Threshold | Type | Why |
   |---|---|---|
   | 50% of budgeted | Actual | Early warning while it's still cheap |
   | 100% of budgeted | Actual | You've hit the ceiling |
   | 100% of budgeted | **Forecasted** | Warns *before* you get there — this is the one that actually saves you |

7. Email each to your address. Confirm the subscription email.

The forecasted alert matters most: actual-cost alerts arrive after the money is
spent, which for a runaway loop can be a day late.

---

## Option B: AWS CLI

Requires the CLI configured (see below). Replace the email first.

```bash
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)

cat > /tmp/budget.json <<'EOF'
{
  "BudgetName": "tripwire-monthly",
  "BudgetLimit": { "Amount": "10", "Unit": "USD" },
  "TimeUnit": "MONTHLY",
  "BudgetType": "COST"
}
EOF

cat > /tmp/notifications.json <<'EOF'
[
  {
    "Notification": {
      "NotificationType": "FORECASTED",
      "ComparisonOperator": "GREATER_THAN",
      "Threshold": 100,
      "ThresholdType": "PERCENTAGE"
    },
    "Subscribers": [
      { "SubscriptionType": "EMAIL", "Address": "YOU@example.com" }
    ]
  },
  {
    "Notification": {
      "NotificationType": "ACTUAL",
      "ComparisonOperator": "GREATER_THAN",
      "Threshold": 50,
      "ThresholdType": "PERCENTAGE"
    },
    "Subscribers": [
      { "SubscriptionType": "EMAIL", "Address": "YOU@example.com" }
    ]
  }
]
EOF

aws budgets create-budget \
  --account-id "$ACCOUNT" \
  --budget file:///tmp/budget.json \
  --notifications-with-subscribers file:///tmp/notifications.json
```

Verify:

```bash
aws budgets describe-budgets --account-id "$ACCOUNT" \
  --query 'Budgets[].{Name:BudgetName,Limit:BudgetLimit.Amount}'
```

---

## Also worth doing, once

**Billing alerts must be enabled for the root account** before budgets can fire
at all: **Billing → Billing preferences → Alert preferences → Receive AWS Free
Tier alerts / Receive CloudWatch billing alerts**.

**Set a zero-spend guard if this is a throwaway account.** A `$1` budget with a
forecasted alert at 100% tells you the moment anything leaves the free tier.

---

## Prerequisites you don't have yet

Neither tool is installed on this machine:

```bash
sudo pacman -S --needed terraform aws-cli-v2
```

Run that in your own terminal (it needs a TTY for the sudo prompt — prefixing
the line with `!` in this session works too).

Then configure credentials:

```bash
aws configure          # or: aws configure sso
aws sts get-caller-identity   # must return your account before going further
```

Use an IAM user or role with admin-equivalent permissions for the apply — the
stack creates IAM roles, KMS keys, CloudTrail resources, and SSM parameters.
Do **not** use root access keys.
