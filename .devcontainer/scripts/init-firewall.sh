#!/bin/bash
# Restricts outbound network access of the Dev Container to an allowlist.
# Adapted from the firewall of the official Claude Code Dev Container:
# https://github.com/anthropics/claude-code/blob/main/.devcontainer/init-firewall.sh
set -euo pipefail
IFS=$'\n\t'

readonly ALLOWED_DOMAINS=(
  "api.anthropic.com"
  "registry.npmjs.org"
  "marketplace.visualstudio.com"
  "update.code.visualstudio.com"
  "vscode.blob.core.windows.net"
)
readonly ALLOWED_IP_SET="allowed-destinations"
readonly DOCKER_DNS_IP="127.0.0.11"
readonly BLOCKED_TEST_URL="https://example.com"
readonly ALLOWED_TEST_URL="https://api.github.com/zen"

save_docker_dns_rules() {
  iptables-save -t nat | grep "$DOCKER_DNS_IP" || true
}

restore_docker_dns_rules() {
  local docker_dns_rules="$1"
  [ -z "$docker_dns_rules" ] && return
  iptables -t nat -N DOCKER_OUTPUT 2>/dev/null || true
  iptables -t nat -N DOCKER_POSTROUTING 2>/dev/null || true
  printf '%s\n' "$docker_dns_rules" | grep -- "-A" | xargs -L 1 iptables -t nat
}

reset_firewall() {
  iptables -P INPUT ACCEPT
  iptables -P OUTPUT ACCEPT
  iptables -P FORWARD ACCEPT
  iptables -F
  iptables -X
  iptables -t nat -F
  iptables -t nat -X
  iptables -t mangle -F
  iptables -t mangle -X
  ipset destroy "$ALLOWED_IP_SET" 2>/dev/null || true
}

block_ipv6() {
  if ! ip6tables -L >/dev/null 2>&1; then
    return
  fi
  ip6tables -F
  ip6tables -A INPUT -i lo -j ACCEPT
  ip6tables -A OUTPUT -o lo -j ACCEPT
  ip6tables -P INPUT DROP
  ip6tables -P FORWARD DROP
  ip6tables -P OUTPUT DROP
}

allow_dns_and_loopback() {
  iptables -A OUTPUT -p udp --dport 53 -j ACCEPT
  iptables -A INPUT -p udp --sport 53 -j ACCEPT
  iptables -A INPUT -i lo -j ACCEPT
  iptables -A OUTPUT -o lo -j ACCEPT
}

add_github_ranges() {
  local github_meta
  github_meta="$(curl --silent --fail --show-error https://api.github.com/meta)"
  if ! printf '%s' "$github_meta" | jq --exit-status '.web and .api and .git' >/dev/null; then
    echo "GitHub meta response lacks the expected IP ranges." >&2
    exit 1
  fi
  printf '%s' "$github_meta" \
    | jq --raw-output '(.web + .api + .git)[] | select(contains(":") | not)' \
    | aggregate -q \
    | while read -r cidr; do
      ipset add "$ALLOWED_IP_SET" "$cidr" -exist
    done
}

add_allowed_domains() {
  local domain ips ip
  for domain in "${ALLOWED_DOMAINS[@]}"; do
    ips="$(dig +noall +answer A "$domain" | awk '$4 == "A" { print $5 }')"
    if [ -z "$ips" ]; then
      echo "Failed to resolve $domain." >&2
      exit 1
    fi
    for ip in $ips; do
      ipset add "$ALLOWED_IP_SET" "$ip" -exist
    done
  done
}

allow_host_network() {
  local host_ip host_network
  host_ip="$(ip route | awk '/^default/ { print $3; exit }')"
  if [ -z "$host_ip" ]; then
    echo "Failed to detect the host IP." >&2
    exit 1
  fi
  host_network="$(printf '%s' "$host_ip" | sed 's/\.[0-9]*$/.0\/24/')"
  iptables -A INPUT -s "$host_network" -j ACCEPT
  iptables -A OUTPUT -d "$host_network" -j ACCEPT
}

deny_everything_else() {
  iptables -P INPUT DROP
  iptables -P FORWARD DROP
  iptables -P OUTPUT DROP
  iptables -A INPUT -m state --state ESTABLISHED,RELATED -j ACCEPT
  iptables -A OUTPUT -m state --state ESTABLISHED,RELATED -j ACCEPT
  iptables -A OUTPUT -m set --match-set "$ALLOWED_IP_SET" dst -j ACCEPT
  iptables -A OUTPUT -j REJECT --reject-with icmp-admin-prohibited
}

verify_firewall() {
  if curl --silent --connect-timeout 5 "$BLOCKED_TEST_URL" >/dev/null; then
    echo "Firewall check failed: $BLOCKED_TEST_URL is reachable." >&2
    exit 1
  fi
  if ! curl --silent --fail --connect-timeout 5 "$ALLOWED_TEST_URL" >/dev/null; then
    echo "Firewall check failed: $ALLOWED_TEST_URL is not reachable." >&2
    exit 1
  fi
}

docker_dns_rules="$(save_docker_dns_rules)"
reset_firewall
restore_docker_dns_rules "$docker_dns_rules"
block_ipv6
allow_dns_and_loopback
ipset create "$ALLOWED_IP_SET" hash:net
add_github_ranges
add_allowed_domains
allow_host_network
deny_everything_else
verify_firewall
echo "Firewall active: outbound traffic is limited to the allowlist."
