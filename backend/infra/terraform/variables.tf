variable "region" {
  description = "AWS region for the whole stack."
  type        = string
  default     = "us-east-1"
}

variable "environment" {
  description = "Environment suffix, e.g. dev / prod."
  type        = string
  default     = "dev"
}

variable "listener_base_url" {
  description = <<-EOT
    Public origin the listeners are served from, without a trailing slash.
    This is baked into every generated token, so it must be stable — changing
    it silently breaks every token already planted. Leave empty on the first
    apply, then set it to the API Gateway URL (or your custom domain) and
    apply again.
  EOT
  type        = string
  default     = ""
}

variable "canary_domain" {
  description = <<-EOT
    Domain used for honey email addresses and DNS tokens. Pick something that
    looks unremarkable inside the environment you're defending — a domain
    named "canary-tokens" tells an attacker exactly what they found.
  EOT
  type        = string
}

variable "dashboard_url" {
  description = "Where the dashboard is served. Used only for deep links in alerts."
  type        = string
  default     = ""
}

variable "cors_origins" {
  description = "Origins allowed to call the management API (the dashboard)."
  type        = list(string)
  default     = []
}

variable "cognito_user_pool_id" {
  description = "Cognito pool that issues dashboard JWTs. Created by Person B's stack."
  type        = string
  default     = ""
}

variable "cognito_client_id" {
  description = "Cognito app client id. Tokens issued for any other client are rejected."
  type        = string
  default     = ""
}

variable "alert_from_email" {
  description = "Verified SES sender address for alert email."
  type        = string
  default     = ""
}

variable "geoip_provider" {
  description = "none | ipapi | ipinfo"
  type        = string
  default     = "none"

  validation {
    condition     = contains(["none", "ipapi", "ipinfo"], var.geoip_provider)
    error_message = "geoip_provider must be one of: none, ipapi, ipinfo."
  }
}

variable "trusted_proxy_hops" {
  description = <<-EOT
    How many proxies in front of the listener append to X-Forwarded-For.
    API Gateway alone is 1; CloudFront in front of API Gateway is 2. Too high
    and an attacker can spoof their own source IP by prepending headers.
  EOT
  type        = number
  default     = 1
}

variable "alert_min_severity" {
  description = "Events below this score are recorded but never paged on."
  type        = number
  default     = 40
}

variable "alert_cooldown_seconds" {
  description = "Collapse repeat alerts for the same token+source within this window."
  type        = number
  default     = 300
}

variable "lambda_zip_path" {
  description = "Deployment package built by scripts/build_lambda.sh."
  type        = string
  default     = "../../build/tripwire.zip"
}

variable "listener_throttle_rate" {
  description = "Steady-state requests/second allowed on the public listener API."
  type        = number
  default     = 50
}

variable "listener_throttle_burst" {
  description = "Burst capacity on the public listener API."
  type        = number
  default     = 100
}

variable "log_retention_days" {
  description = "CloudWatch log retention. Trigger evidence lives in DynamoDB, not logs."
  type        = number
  default     = 30
}

variable "enable_cloudtrail_ingest" {
  description = <<-EOT
    Deploy the CloudTrail trail + EventBridge rule + forwarder that make
    aws_keys tokens work. Turn this on in a dedicated, empty AWS account — see
    docs/CLOUDTRAIL.md for why it must not be your production account.
  EOT
  type        = bool
  default     = false
}

variable "alarm_email" {
  description = "Address to notify when the stack itself is unhealthy (not for token alerts)."
  type        = string
  default     = ""
}

variable "listener_reserved_concurrency" {
  description = <<-EOT
    Concurrency reserved for the public listener. This both guarantees the
    listener capacity and caps it.

    Use -1 (no reservation) on a new AWS account: the default account limit is
    10 concurrent executions and AWS will not let the unreserved pool fall
    below 10, so any reservation is rejected. That is not a loss of protection
    there — the account-wide cap of 10 is stricter than a reservation of 20.
    Once the quota is raised, set this back to 20.
  EOT
  type        = number
  default     = 20
}
