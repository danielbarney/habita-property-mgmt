#!/usr/bin/env bash
# Habita Property — Provision a new Property with a new Admin account and Staff account using curl.
#
# Uses:
#   - Firebase Identity Toolkit REST API (creates Admin & Staff accounts with emailVerified=true)
#   - Cloud Firestore REST API (:commit atomic write for property, members, and user profiles)
#
# Prerequisites:
#   - curl
#   - jq
#   - gcloud CLI authenticated with access to the Firebase project (or set ACCESS_TOKEN env var)
#
# Interactive usage:
#   ./scripts/setup_property.sh
#
# Non-interactive CLI usage:
#   ./scripts/setup_property.sh \
#     --property-name "Residencial Reforma" \
#     --property-address "Av. Reforma 250, CDMX" \
#     --accent-color "#0f766e" \
#     --admin-name "Laura Méndez" \
#     --admin-email "admin@residencialreforma.mx" \
#     --admin-phone "+52 55 1234 5678" \
#     --staff-name "Jorge Pérez" \
#     --staff-email "staff@residencialreforma.mx" \
#     --staff-phone "+52 55 8765 4321"

set -euo pipefail

PROJECT_ID="${FIREBASE_PROJECT_ID:-habita-property-mgmt}"
DATABASE_ID="${FIRESTORE_DATABASE_ID:-(default)}"
ACCENT_COLOR=""
PROPERTY_NAME=""
PROPERTY_ADDRESS=""
ADMIN_NAME=""
ADMIN_EMAIL=""
ADMIN_PASSWORD=""
ADMIN_PHONE=""
ADMIN_UNIT=""
STAFF_NAME=""
STAFF_EMAIL=""
STAFF_PASSWORD=""
STAFF_PHONE=""
STAFF_UNIT=""
REQUIRE_EMAIL_VERIFICATION="false"
REUSE_EXISTING_USERS="false"

usage() {
  cat <<'EOF'
Usage: ./scripts/setup_property.sh [options]

Options:
  --project-id ID              Firebase project ID (default: habita-property-mgmt)
  --database-id ID             Firestore database ID (default: (default))
  --property-name NAME         Property name
  --property-address ADDR      Property street address
  --accent-color HEX           6-digit hex accent color (default: #0f766e)

  --admin-name NAME            Admin full name
  --admin-email EMAIL          Admin email address
  --admin-password PASS        Admin password (min 6 chars; prompted securely if omitted)
  --admin-phone PHONE          Admin phone number (optional)
  --admin-unit UNIT            Admin unit number (optional)

  --staff-name NAME            Staff full name
  --staff-email EMAIL          Staff email address
  --staff-password PASS        Staff password (min 6 chars; prompted securely if omitted)
  --staff-phone PHONE          Staff phone number (optional)
  --staff-unit UNIT            Staff unit number (optional)

  --reuse-existing-users       Attach existing Auth accounts if an email already exists
  --require-email-verification Create accounts with emailVerified=false
  -h, --help                   Show this help message

Auth:
  Uses ACCESS_TOKEN env var if set, otherwise runs: gcloud auth print-access-token
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --project-id) PROJECT_ID="$2"; shift 2 ;;
    --database-id) DATABASE_ID="$2"; shift 2 ;;
    --property-name) PROPERTY_NAME="$2"; shift 2 ;;
    --property-address) PROPERTY_ADDRESS="$2"; shift 2 ;;
    --accent-color) ACCENT_COLOR="$2"; shift 2 ;;
    --admin-name) ADMIN_NAME="$2"; shift 2 ;;
    --admin-email) ADMIN_EMAIL="$2"; shift 2 ;;
    --admin-password) ADMIN_PASSWORD="$2"; shift 2 ;;
    --admin-phone) ADMIN_PHONE="$2"; shift 2 ;;
    --admin-unit) ADMIN_UNIT="$2"; shift 2 ;;
    --staff-name) STAFF_NAME="$2"; shift 2 ;;
    --staff-email) STAFF_EMAIL="$2"; shift 2 ;;
    --staff-password) STAFF_PASSWORD="$2"; shift 2 ;;
    --staff-phone) STAFF_PHONE="$2"; shift 2 ;;
    --staff-unit) STAFF_UNIT="$2"; shift 2 ;;
    --reuse-existing-users) REUSE_EXISTING_USERS="true"; shift ;;
    --require-email-verification) REQUIRE_EMAIL_VERIFICATION="true"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage; exit 1 ;;
  esac
done

for cmd in curl jq; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: '$cmd' is required but not installed." >&2
    exit 1
  fi
done

if [[ -z "${ACCESS_TOKEN:-}" ]]; then
  if ! command -v gcloud >/dev/null 2>&1; then
    echo "Error: set ACCESS_TOKEN env var or install & authenticate gcloud CLI." >&2
    exit 1
  fi
  ACCESS_TOKEN="$(gcloud auth print-access-token)"
fi

prompt_required() {
  local label="$1"
  local default_val="${2:-}"
  local input_val=""
  while true; do
    if [[ -n "$default_val" ]]; then
      read -r -p "${label} [${default_val}]: " input_val
      input_val="${input_val:-$default_val}"
    else
      read -r -p "${label}: " input_val
    fi
    if [[ -n "$input_val" ]]; then
      printf '%s' "$input_val"
      return
    fi
    echo "  Error: this field is required." >&2
  done
}

prompt_optional() {
  local label="$1"
  local input_val=""
  read -r -p "${label} (optional): " input_val
  printf '%s' "$input_val"
}

prompt_password() {
  local label="$1"
  local pw1="" pw2=""
  while true; do
    read -r -s -p "${label} (min 6 characters): " pw1
    echo "" >&2
    if [[ ${#pw1} -lt 6 ]]; then
      echo "  Error: password must be at least 6 characters." >&2
      continue
    fi
    read -r -s -p "Confirm ${label}: " pw2
    echo "" >&2
    if [[ "$pw1" != "$pw2" ]]; then
      echo "  Error: passwords do not match." >&2
      continue
    fi
    printf '%s' "$pw1"
    return
  done
}

echo ""
echo "=== Habita Property — New Property, Admin & Staff Setup (curl) ==="
echo ""

INTERACTIVE="false"
if [[ -z "$PROPERTY_NAME" || -z "$PROPERTY_ADDRESS" || -z "$ADMIN_EMAIL" || -z "$STAFF_EMAIL" ]]; then
  INTERACTIVE="true"
fi

[[ -z "$PROPERTY_NAME" ]] && PROPERTY_NAME="$(prompt_required "Property name")"
[[ -z "$PROPERTY_ADDRESS" ]] && PROPERTY_ADDRESS="$(prompt_required "Property address")"
if [[ -z "$ACCENT_COLOR" ]]; then
  if [[ "$INTERACTIVE" == "true" ]]; then
    ACCENT_COLOR="$(prompt_required "Accent color (hex)" "#0f766e")"
  else
    ACCENT_COLOR="#0f766e"
  fi
fi

if [[ ! "$ACCENT_COLOR" =~ ^#[0-9a-fA-F]{6}$ ]]; then
  echo "Error: accent color must be a 6-digit hex color like #0f766e." >&2
  exit 1
fi

echo ""
echo "--- Admin Account ---"
[[ -z "$ADMIN_NAME" ]] && ADMIN_NAME="$(prompt_required "Admin full name")"
[[ -z "$ADMIN_EMAIL" ]] && ADMIN_EMAIL="$(prompt_required "Admin email")"
ADMIN_EMAIL="$(printf '%s' "$ADMIN_EMAIL" | tr '[:upper:]' '[:lower:]')"
if [[ "$INTERACTIVE" == "true" && -z "$ADMIN_PHONE" ]]; then
  ADMIN_PHONE="$(prompt_optional "Admin phone")"
fi
if [[ "$INTERACTIVE" == "true" && -z "$ADMIN_UNIT" ]]; then
  ADMIN_UNIT="$(prompt_optional "Admin unit")"
fi

echo ""
echo "--- Staff Account ---"
[[ -z "$STAFF_NAME" ]] && STAFF_NAME="$(prompt_required "Staff full name")"
[[ -z "$STAFF_EMAIL" ]] && STAFF_EMAIL="$(prompt_required "Staff email")"
STAFF_EMAIL="$(printf '%s' "$STAFF_EMAIL" | tr '[:upper:]' '[:lower:]')"
if [[ "$INTERACTIVE" == "true" && -z "$STAFF_PHONE" ]]; then
  STAFF_PHONE="$(prompt_optional "Staff phone")"
fi
if [[ "$INTERACTIVE" == "true" && -z "$STAFF_UNIT" ]]; then
  STAFF_UNIT="$(prompt_optional "Staff unit")"
fi

if [[ "$ADMIN_EMAIL" == "$STAFF_EMAIL" ]]; then
  echo "Error: Admin email and Staff email must be different." >&2
  exit 1
fi

IDP_BASE="https://identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}"
FS_BASE="https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents"
DOC_PREFIX="projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents"

lookup_uid_by_email() {
  local email="$1"
  local body resp
  body="$(jq -n --arg email "$email" '{email: [$email]}')"
  resp="$(curl -sS -X POST "${IDP_BASE}/accounts:lookup" \
    -H "Authorization: Bearer ${ACCESS_TOKEN}" \
    -H "x-goog-user-project: ${PROJECT_ID}" \
    -H "Content-Type: application/json" \
    -d "$body")"
  jq -r '.users[0].localId // empty' <<<"$resp"
}

create_auth_account() {
  local email="$1" password="$2" display_name="$3" role_label="$4"
  local email_verified_json="true"
  [[ "$REQUIRE_EMAIL_VERIFICATION" == "true" ]] && email_verified_json="false"

  local body resp uid err_msg
  body="$(jq -n \
    --arg email "$email" \
    --arg password "$password" \
    --arg displayName "${display_name:0:120}" \
    --argjson emailVerified "$email_verified_json" \
    '{email: $email, password: $password, displayName: $displayName, emailVerified: $emailVerified}')"

  resp="$(curl -sS -X POST "${IDP_BASE}/accounts" \
    -H "Authorization: Bearer ${ACCESS_TOKEN}" \
    -H "x-goog-user-project: ${PROJECT_ID}" \
    -H "Content-Type: application/json" \
    -d "$body")"

  uid="$(jq -r '.localId // empty' <<<"$resp")"
  if [[ -z "$uid" ]]; then
    err_msg="$(jq -r '.error.message // "Unknown error"' <<<"$resp")"
    echo "Error creating ${role_label} Auth account (${email}): ${err_msg}" >&2
    return 1
  fi
  printf '%s' "$uid"
}

delete_auth_account() {
  local uid="$1"
  local body
  body="$(jq -n --arg uid "$uid" '{localId: $uid}')"
  curl -sS -X POST "${IDP_BASE}/accounts:delete" \
    -H "Authorization: Bearer ${ACCESS_TOKEN}" \
    -H "x-goog-user-project: ${PROJECT_ID}" \
    -H "Content-Type: application/json" \
    -d "$body" >/dev/null || true
}

doc_exists() {
  local rel_path="$1"
  local status
  status="$(curl -sS -o /dev/null -w '%{http_code}' \
    -H "Authorization: Bearer ${ACCESS_TOKEN}" \
    -H "x-goog-user-project: ${PROJECT_ID}" \
    "${FS_BASE}/${rel_path}")"
  [[ "$status" == "200" ]]
}

# Resolve or prompt passwords before making mutations
ADMIN_UID="$(lookup_uid_by_email "$ADMIN_EMAIL")"
ADMIN_CREATED="false"
if [[ -n "$ADMIN_UID" ]]; then
  if [[ "$REUSE_EXISTING_USERS" != "true" ]]; then
    echo "Error: Admin email '${ADMIN_EMAIL}' already exists (uid=${ADMIN_UID}). Use a new email or pass --reuse-existing-users." >&2
    exit 1
  fi
elif [[ -z "$ADMIN_PASSWORD" ]]; then
  ADMIN_PASSWORD="$(prompt_password "Admin password (${ADMIN_EMAIL})")"
fi

STAFF_UID="$(lookup_uid_by_email "$STAFF_EMAIL")"
STAFF_CREATED="false"
if [[ -n "$STAFF_UID" ]]; then
  if [[ "$REUSE_EXISTING_USERS" != "true" ]]; then
    echo "Error: Staff email '${STAFF_EMAIL}' already exists (uid=${STAFF_UID}). Use a new email or pass --reuse-existing-users." >&2
    exit 1
  fi
elif [[ -z "$STAFF_PASSWORD" ]]; then
  STAFF_PASSWORD="$(prompt_password "Staff password (${STAFF_EMAIL})")"
fi

CREATED_UIDS=()
cleanup_on_failure() {
  if [[ ${#CREATED_UIDS[@]} -gt 0 ]]; then
    echo "Rolling back newly created Firebase Auth accounts..." >&2
    for uid in "${CREATED_UIDS[@]}"; do
      delete_auth_account "$uid"
    done
  fi
}

echo ""
echo "1/3 Creating Firebase Auth accounts..."
if [[ -z "$ADMIN_UID" ]]; then
  ADMIN_UID="$(create_auth_account "$ADMIN_EMAIL" "$ADMIN_PASSWORD" "$ADMIN_NAME" "Admin")"
  ADMIN_CREATED="true"
  CREATED_UIDS+=("$ADMIN_UID")
fi

if [[ -z "$STAFF_UID" ]]; then
  if ! STAFF_UID="$(create_auth_account "$STAFF_EMAIL" "$STAFF_PASSWORD" "$STAFF_NAME" "Staff")"; then
    cleanup_on_failure
    exit 1
  fi
  STAFF_CREATED="true"
  CREATED_UIDS+=("$STAFF_UID")
fi

echo "2/3 Creating property and committing Firestore records..."
PROPERTY_ID="$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 20)"

ADMIN_USER_EXISTS="false"
if doc_exists "users/${ADMIN_UID}"; then
  ADMIN_USER_EXISTS="true"
fi
STAFF_USER_EXISTS="false"
if doc_exists "users/${STAFF_UID}"; then
  STAFF_USER_EXISTS="true"
fi

build_user_write() {
  local uid="$1" name="$2" email="$3" phone="$4" exists="$5"
  if [[ "$exists" == "true" ]]; then
    jq -n \
      --arg docName "${DOC_PREFIX}/users/${uid}" \
      --arg propId "$PROPERTY_ID" \
      '{
        transform: {
          document: $docName,
          fieldTransforms: [
            {
              fieldPath: "propertyIds",
              appendMissingElements: { values: [{ stringValue: $propId }] }
            },
            {
              fieldPath: "updatedAt",
              setToServerValue: "REQUEST_TIME"
            }
          ]
        }
      }'
  else
    jq -n \
      --arg docName "${DOC_PREFIX}/users/${uid}" \
      --arg name "${name:0:120}" \
      --arg email "${email:0:200}" \
      --arg phone "${phone:0:30}" \
      --arg propId "$PROPERTY_ID" \
      '{
        update: {
          name: $docName,
          fields: {
            name:        { stringValue: $name },
            email:       { stringValue: $email },
            phone:       { stringValue: $phone },
            propertyIds: { arrayValue: { values: [{ stringValue: $propId }] } }
          }
        },
        updateTransforms: [
          { fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" },
          { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }
        ]
      }'
  fi
}

ADMIN_USER_WRITE="$(build_user_write "$ADMIN_UID" "$ADMIN_NAME" "$ADMIN_EMAIL" "$ADMIN_PHONE" "$ADMIN_USER_EXISTS")"
STAFF_USER_WRITE="$(build_user_write "$STAFF_UID" "$STAFF_NAME" "$STAFF_EMAIL" "$STAFF_PHONE" "$STAFF_USER_EXISTS")"

COMMIT_PAYLOAD="$(jq -n \
  --arg propDoc "${DOC_PREFIX}/properties/${PROPERTY_ID}" \
  --arg propName "${PROPERTY_NAME:0:120}" \
  --arg propAddr "${PROPERTY_ADDRESS:0:240}" \
  --arg accent "$ACCENT_COLOR" \
  --arg adminUid "$ADMIN_UID" \
  --arg adminDoc "${DOC_PREFIX}/properties/${PROPERTY_ID}/members/${ADMIN_UID}" \
  --arg adminName "${ADMIN_NAME:0:120}" \
  --arg adminEmail "${ADMIN_EMAIL:0:200}" \
  --arg adminPhone "${ADMIN_PHONE:0:30}" \
  --arg adminUnit "${ADMIN_UNIT:0:32}" \
  --arg staffUid "$STAFF_UID" \
  --arg staffDoc "${DOC_PREFIX}/properties/${PROPERTY_ID}/members/${STAFF_UID}" \
  --arg staffName "${STAFF_NAME:0:120}" \
  --arg staffEmail "${STAFF_EMAIL:0:200}" \
  --arg staffPhone "${STAFF_PHONE:0:30}" \
  --arg staffUnit "${STAFF_UNIT:0:32}" \
  --argjson adminUserWrite "$ADMIN_USER_WRITE" \
  --argjson staffUserWrite "$STAFF_USER_WRITE" \
  '{
    writes: [
      {
        update: {
          name: $propDoc,
          fields: {
            name:        { stringValue: $propName },
            address:     { stringValue: $propAddr },
            accentColor: { stringValue: $accent },
            createdBy:   { stringValue: $adminUid }
          }
        },
        updateTransforms: [
          { fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }
        ]
      },
      {
        update: {
          name: $adminDoc,
          fields: {
            uid:        { stringValue: $adminUid },
            name:       { stringValue: $adminName },
            email:      { stringValue: $adminEmail },
            phone:      { stringValue: $adminPhone },
            role:       { stringValue: "admin" },
            unitNumber: { stringValue: $adminUnit },
            status:     { stringValue: "active" }
          }
        },
        updateTransforms: [
          { fieldPath: "joinedAt", setToServerValue: "REQUEST_TIME" }
        ]
      },
      {
        update: {
          name: $staffDoc,
          fields: {
            uid:        { stringValue: $staffUid },
            name:       { stringValue: $staffName },
            email:      { stringValue: $staffEmail },
            phone:      { stringValue: $staffPhone },
            role:       { stringValue: "staff" },
            unitNumber: { stringValue: $staffUnit },
            status:     { stringValue: "active" }
          }
        },
        updateTransforms: [
          { fieldPath: "joinedAt", setToServerValue: "REQUEST_TIME" }
        ]
      },
      $adminUserWrite,
      $staffUserWrite
    ]
  }')"

COMMIT_RESP="$(curl -sS -w '\n%{http_code}' -X POST "${FS_BASE}:commit" \
  -H "Authorization: Bearer ${ACCESS_TOKEN}" \
  -H "x-goog-user-project: ${PROJECT_ID}" \
  -H "Content-Type: application/json" \
  -d "$COMMIT_PAYLOAD")"

HTTP_CODE="$(tail -n1 <<<"$COMMIT_RESP")"
RESP_BODY="$(sed '$d' <<<"$COMMIT_RESP")"

if [[ "$HTTP_CODE" -lt 200 || "$HTTP_CODE" -ge 300 ]]; then
  echo "Error committing Firestore documents (HTTP ${HTTP_CODE}):" >&2
  echo "$RESP_BODY" >&2
  cleanup_on_failure
  exit 1
fi

echo "3/3 Done!"
echo ""
echo "Provisioned workspace summary:"
echo "  Property ID : ${PROPERTY_ID}"
echo "  Property    : ${PROPERTY_NAME} (${PROPERTY_ADDRESS})"
echo "  Admin       : ${ADMIN_NAME} <${ADMIN_EMAIL}> (uid=${ADMIN_UID}, created=${ADMIN_CREATED})"
echo "  Staff       : ${STAFF_NAME} <${STAFF_EMAIL}> (uid=${STAFF_UID}, created=${STAFF_CREATED})"
echo "  App URL     : /p/${PROPERTY_ID}/dashboard"
echo ""
