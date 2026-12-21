#!/usr/bin/env bash
# Deploys Project Change Desk to Google Cloud Run, sized to stay inside the free tier / free-trial credits.
# Prereqs (once): gcloud installed, `gcloud auth login`, a project with billing (free-trial) attached.
#   PROJECT_ID=my-project OPENROUTER_API_KEY=... ./deploy/gcp-deploy.sh
set -euo pipefail
: "${PROJECT_ID:?set PROJECT_ID}"
REGION="${REGION:-us-central1}"      # free-tier eligible region
SERVICE="${SERVICE:-project-change-desk}"

gcloud config set project "$PROJECT_ID" >/dev/null
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com

# Secrets live in Secret Manager, never in the image or repo.
mk_secret() { # name value
  gcloud secrets describe "$1" >/dev/null 2>&1 || gcloud secrets create "$1" --replication-policy=automatic >/dev/null
  printf '%s' "$2" | gcloud secrets versions add "$1" --data-file=- >/dev/null
}
if [ -z "${OPENROUTER_API_KEY:-}" ] && [ -f .env ]; then OPENROUTER_API_KEY="$(grep -E '^OPENROUTER_API_KEY=' .env | cut -d= -f2-)"; fi
: "${OPENROUTER_API_KEY:?set OPENROUTER_API_KEY or put it in .env}"
mk_secret pcd-openrouter-key "$OPENROUTER_API_KEY"
mk_secret pcd-jwt-secret "$(openssl rand -hex 32)"
DEMO_PASSWORD="$(openssl rand -base64 12 | tr -d '=+/')"   # public URL: do not ship the well-known demo password
mk_secret pcd-seed-password "$DEMO_PASSWORD"

PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
for s in pcd-openrouter-key pcd-jwt-secret pcd-seed-password; do
  gcloud secrets add-iam-policy-binding "$s" --member="serviceAccount:${PROJECT_NUMBER}-compute@developer.gserviceaccount.com" --role=roles/secretmanager.secretAccessor >/dev/null
done

# Cost guards: scale to zero, a single instance, 1 vCPU/512Mi, request-based billing (CPU only while serving).
gcloud run deploy "$SERVICE" --source . --region "$REGION" --allow-unauthenticated \
  --min-instances=0 --max-instances=1 --concurrency=40 --cpu=1 --memory=512Mi --timeout=60 --cpu-throttling \
  --set-env-vars="NODE_ENV=production,COOKIE_SECURE=true,DATABASE_PATH=/tmp/app.sqlite,AI_MAX_RUNS_PER_ORG_PER_DAY=10,AI_TIMEOUT_MS=30000" \
  --set-secrets="OPENROUTER_API_KEY=pcd-openrouter-key:latest,JWT_SECRET=pcd-jwt-secret:latest,SEED_PASSWORD=pcd-seed-password:latest"

echo "Demo password for all test accounts: $DEMO_PASSWORD"
gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)'
