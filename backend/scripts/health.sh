#!/usr/bin/env bash
# Stack health, on demand.
#
# CloudWatch alarms hold their state whether or not anyone is subscribed to the
# SNS topic — email is a push channel, not the source of truth. So this reads
# the same state an alarm email would have told you about, plus the things
# worth knowing that no alarm covers.
#
# Usage:  ./backend/scripts/health.sh  [environment]   (default: prod)
set -euo pipefail

ENV="${1:-prod}"
NAME="tripwire-${ENV}"
REGION="${AWS_REGION:-us-east-1}"

echo "TripWire health — ${NAME} (${REGION}), $(date -u '+%Y-%m-%d %H:%M UTC')"
echo

# --- alarms ----------------------------------------------------------------
echo "ALARMS"
aws cloudwatch describe-alarms --alarm-name-prefix "$NAME" --region "$REGION" \
  --query 'MetricAlarms[].{Alarm:AlarmName,State:StateValue}' --output text 2>/dev/null |
  while read -r alarm state; do
    case "$state" in
      OK)                printf '  \033[32m OK  \033[0m %s\n' "$alarm" ;;
      ALARM)             printf '  \033[31mALARM\033[0m %s\n' "$alarm" ;;
      INSUFFICIENT_DATA) printf '  \033[33m ---  \033[0m %s (no data yet)\n' "$alarm" ;;
    esac
  done

IN_ALARM=$(aws cloudwatch describe-alarms --alarm-name-prefix "$NAME" --region "$REGION" \
  --state-value ALARM --query 'length(MetricAlarms)' --output text 2>/dev/null || echo 0)
echo "  -> ${IN_ALARM} alarm(s) firing"
echo

# --- dead letter queue -----------------------------------------------------
# The one that matters most: messages here mean an alert was generated and
# never delivered. A honeytoken fired and nobody was told.
echo "DEAD LETTER QUEUE"
DLQ=$(aws sqs get-queue-url --queue-name "${NAME}-alerts-dlq.fifo" --region "$REGION" \
  --query QueueUrl --output text 2>/dev/null || echo "")
if [ -n "$DLQ" ]; then
  DEPTH=$(aws sqs get-queue-attributes --queue-url "$DLQ" --region "$REGION" \
    --attribute-names ApproximateNumberOfMessages \
    --query 'Attributes.ApproximateNumberOfMessages' --output text 2>/dev/null || echo "?")
  if [ "$DEPTH" = "0" ]; then
    echo "  empty"
  else
    printf '  \033[31m%s undelivered alert(s)\033[0m — a trigger fired and nobody was told\n' "$DEPTH"
  fi
else
  echo "  (queue not found)"
fi
echo

# --- lambda errors ---------------------------------------------------------
echo "LAMBDA ERRORS (last 24h)"
START=$(date -u -d '24 hours ago' '+%Y-%m-%dT%H:%M:%S' 2>/dev/null || date -u -v-24H '+%Y-%m-%dT%H:%M:%S')
END=$(date -u '+%Y-%m-%dT%H:%M:%S')
for fn in listener management notifier; do
  N=$(aws cloudwatch get-metric-statistics --region "$REGION" \
        --namespace AWS/Lambda --metric-name Errors \
        --dimensions Name=FunctionName,Value="${NAME}-${fn}" \
        --start-time "$START" --end-time "$END" --period 86400 --statistics Sum \
        --query 'Datapoints[0].Sum' --output text 2>/dev/null || echo "None")
  [ "$N" = "None" ] && N=0
  printf '  %-12s %s\n' "$fn" "${N%.*}"
done
echo

# --- endpoints -------------------------------------------------------------
# An alarm tells you a metric crossed a threshold. This tells you the thing is
# actually answering, which is a different question.
echo "ENDPOINTS"
TFDIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../infra/terraform" && pwd)"
MGMT=$(terraform -chdir="$TFDIR" output -raw management_api_url 2>/dev/null || echo "")
LIS=$(terraform -chdir="$TFDIR" output -raw listener_base_url 2>/dev/null || echo "")

probe() { # url expected label
  local code
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$1" 2>/dev/null || echo 000)
  if [ "$code" = "$2" ]; then printf '  \033[32m ok  \033[0m %-12s %s\n' "$3" "$code"
  else printf '  \033[31mFAIL \033[0m %-12s %s (expected %s)\n' "$3" "$code" "$2"; fi
}
[ -n "$MGMT" ] && probe "$MGMT/api/tokens" 401 "management"   # 401 = up and refusing anonymous
[ -n "$LIS" ]  && probe "$LIS/t/health-probe" 404 "listener"  # 404 = up, no such token
echo

echo "Full detail: https://${REGION}.console.aws.amazon.com/cloudwatch/home?region=${REGION}#alarmsV2:"
