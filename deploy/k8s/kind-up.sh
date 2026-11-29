#!/usr/bin/env bash
# Create the kind cluster, load the locally built images, and deploy Settle.
#   deploy/k8s/kind-up.sh          (from the repository root)
set -euo pipefail
cd "$(dirname "$0")/../.."

kind get clusters | grep -qx settle || kind create cluster --config deploy/k8s/kind-config.yaml

# metrics-server feeds CPU usage to the HorizontalPodAutoscaler. kind's kubelets use
# self-signed certificates, hence --kubelet-insecure-tls (local clusters only).
kubectl apply -f https://github.com/kubernetes-sigs/metrics-server/releases/download/v0.7.2/components.yaml
kubectl -n kube-system patch deployment metrics-server --type=json \
  -p '[{"op":"add","path":"/spec/template/spec/containers/0/args/-","value":"--kubelet-insecure-tls"}]' || true

for service in payments-api webhook-service risk-service mock-merchant; do
  docker build -q -t "settle/$service:dev" "services/$service"
  kind load docker-image --name settle "settle/$service:dev"
done
docker build -q -t settle/dashboard:dev dashboard
kind load docker-image --name settle settle/dashboard:dev

kubectl apply -k deploy/k8s/overlays/kind
kubectl -n settle wait --for=condition=complete job/payments-migrate job/webhook-migrate --timeout=300s
kubectl -n settle rollout status deployment --timeout=300s
kubectl -n settle get pods
echo "dashboard: http://localhost:18080  payments-api: http://localhost:18000  webhook admin: http://localhost:18001"
