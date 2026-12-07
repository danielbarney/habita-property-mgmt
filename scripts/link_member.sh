#!/usr/bin/env bash
# Habita Property — Link an existing Firebase Auth account (by UID) to a Property using curl.
#
# Links a user who already created their account to an existing property as 'owner' or 'tenant',
# sets their unit number & contact info, and syncs /users/{uid}, /members/{uid}, /units, and
# any matching pending /propertyInvites via Firestore & Identity Toolkit REST APIs.
#
# Prerequisites:
#   - curl
#   - jq
#   - gcloud CLI authenticated with access to the Firebase project (or set ACCESS_TOKEN env var)
#
# Interactive usage:
#   ./scripts/link_member.sh
#
# Non-interactive CLI usage:
#   ./scripts/link_member.sh \
#     --property-id "PROPERTY_DOC_ID" \
#     --uid "EXISTING_FIREBASE_AUTH_UID" \
#     --role owner \
#     --unit "204" \
#     --name "Sofía Ramírez" \
#     --phone "+52 55 4128 9034" \
#     --floor 2 \
#     --monthly-dues 3850

set -euo pipefail

PROJECT_ID="${FIREBASE_PROJECT_ID:-habita-property-mgmt}"
DATABASE_ID="${FIRESTORE_DATABASE_ID:-(default)}"
PROPERTY_ID=""
USER_UID=""
ROLE=""
UNIT_NUMBER=""
FULL_NAME=""
PHONE=""
EMERGENCY_NAME=""
EMERGENCY_PHONE=""
FLOOR=""
MONTHLY_DUES=""
SKIP_UNIT_SYNC="false"
NAME_PASSED="false"
PHONE_PASSED="false"
EMERGENCY_NAME_PASSED="false"
EMERGENCY_PHONE_PASSED="false"

usage() {
  cat <<'EOF'
Usage: ./scripts/link_member.sh [options]

Options:
  --project-id ID          Firebase project ID (default: habita-property-mgmt)
  --database-id ID         Firestore database ID (default: (default))
  --property-id ID         Target Firestore property document ID
  --uid UID                Existing Firebase Authentication user UID
  --role ROLE              Role inside the property: 'owner' or 'tenant'
  --unit UNIT              Unit number (e.g. '101', '3B', 'PH-1')
  --name NAME              Contact full name (defaults to existing profile/Auth displayName)
  --phone PHONE            Contact phone number (e.g. '+52 55 1234 5678')
  --emergency-name NAME    Emergency contact full name (optional)
  --emergency-phone PHONE  Emergency contact phone number (optional)
  --floor INT              Unit floor (-5 to 200; used when creating a new unit for an owner)
  --monthly-dues NUM       Monthly HOA dues (0 to 100000; used when creating a new unit)
  --skip-unit-sync         Only update /users and /members without modifying /units
  -h, --help               Show this help message

Auth:
  Uses ACCESS_TOKEN env var if set, otherwise runs: gcloud auth print-access-token
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --project-id) PROJECT_ID="$2"; shift 2 ;;
    --database-id) DATABASE_ID="$2"; shift 2 ;;
    --property-id) PROPERTY_ID="$2"; shift 2 ;;
    --uid) USER_UID="$2"; shift 2 ;;
    --role) ROLE="$(printf '%s' "$2" | tr '[:upper:]' '[:lower:]')"; shift 2 ;;
    --unit) UNIT_NUMBER="$2"; shift 2 ;;
    --name) FULL_NAME="$2"; NAME_PASSED="true"; shift 2 ;;
    --phone) PHONE="$2"; PHONE_PASSED="true"; shift 2 ;;
    --emergency-name) EMERGENCY_NAME="$2"; EMERGENCY_NAME_PASSED="true"; shift 2 ;;
    --emergency-phone) EMERGENCY_PHONE="$2"; EMERGENCY_PHONE_PASSED="true"; shift 2 ;;
    --floor) FLOOR="$2"; shift 2 ;;
    --monthly-dues) MONTHLY_DUES="$2"; shift 2 ;;
    --skip-unit-sync) SKIP_UNIT_SYNC="true"; shift ;;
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
  local default_val="${2:-}"
  local input_val=""
  if [[ -n "$default_val" ]]; then
    read -r -p "${label} [${default_val}]: " input_val
    printf '%s' "${input_val:-$default_val}"
  else
    read -r -p "${label} (optional): " input_val
    printf '%s' "$input_val"
  fi
}

INTERACTIVE="false"
if [[ -z "$PROPERTY_ID" || -z "$USER_UID" || -z "$ROLE" || -z "$UNIT_NUMBER" ]]; then
  INTERACTIVE="true"
fi

echo ""
echo "=== Habita Property — Link Existing Account to Property (curl) ==="
echo ""

[[ -z "$PROPERTY_ID" ]] && PROPERTY_ID="$(prompt_required "Property ID")"
if [[ ! "$PROPERTY_ID" =~ ^[a-zA-Z0-9_-]{1,128}$ ]]; then
  echo "Error: invalid property ID format: ${PROPERTY_ID}" >&2
  exit 1
fi

IDP_BASE="https://identitytoolkit.googleapis.com/v1/projects/${PROJECT_ID}"
FS_BASE="https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents"
DOC_PREFIX="projects/${PROJECT_ID}/databases/${DATABASE_ID}/documents"

# 1. Verify property exists
PROP_RESP="$(curl -sS -w '\n%{http_code}' \
  -H "Authorization: Bearer ${ACCESS_TOKEN}" \
  -H "x-goog-user-project: ${PROJECT_ID}" \
  "${FS_BASE}/properties/${PROPERTY_ID}")"
PROP_HTTP="$(tail -n1 <<<"$PROP_RESP")"
PROP_BODY="$(sed '$d' <<<"$PROP_RESP")"
if [[ "$PROP_HTTP" != "200" ]]; then
  echo "Error: property '${PROPERTY_ID}' not found in Firestore (HTTP ${PROP_HTTP})." >&2
  exit 1
fi
PROPERTY_NAME="$(jq -r '.fields.name.stringValue // empty' <<<"$PROP_BODY")"
echo "Target property: ${PROPERTY_NAME:-$PROPERTY_ID} (${PROPERTY_ID})"

# 2. Look up existing Firebase Auth user by UID
[[ -z "$USER_UID" ]] && USER_UID="$(prompt_required "Existing user UID")"
if [[ ! "$USER_UID" =~ ^[a-zA-Z0-9_-]{1,128}$ ]]; then
  echo "Error: invalid user UID format: ${USER_UID}" >&2
  exit 1
fi

AUTH_LOOKUP_PAYLOAD="$(jq -n --arg uid "$USER_UID" '{localId: [$uid]}')"
AUTH_RESP="$(curl -sS -X POST "${IDP_BASE}/accounts:lookup" \
  -H "Authorization: Bearer ${ACCESS_TOKEN}" \
  -H "x-goog-user-project: ${PROJECT_ID}" \
  -H "Content-Type: application/json" \
  -d "$AUTH_LOOKUP_PAYLOAD")"

FOUND_UID="$(jq -r '.users[0].localId // empty' <<<"$AUTH_RESP")"
if [[ -z "$FOUND_UID" ]]; then
  echo "Error: no Firebase Auth user found with UID '${USER_UID}'." >&2
  exit 1
fi

EMAIL="$(jq -r '.users[0].email // empty' <<<"$AUTH_RESP" | tr '[:upper:]' '[:lower:]')"
AUTH_DISPLAY_NAME="$(jq -r '.users[0].displayName // empty' <<<"$AUTH_RESP")"
if [[ -z "$EMAIL" ]]; then
  echo "Error: Firebase Auth user '${USER_UID}' has no email address configured." >&2
  exit 1
fi

# Fetch existing /users/{uid} doc if present
USER_RESP="$(curl -sS -w '\n%{http_code}' \
  -H "Authorization: Bearer ${ACCESS_TOKEN}" \
  -H "x-goog-user-project: ${PROJECT_ID}" \
  "${FS_BASE}/users/${USER_UID}")"
USER_HTTP="$(tail -n1 <<<"$USER_RESP")"
USER_BODY="$(sed '$d' <<<"$USER_RESP")"
USER_DOC_EXISTS="false"
EXISTING_NAME=""
EXISTING_PHONE=""
EXISTING_EMERG_NAME=""
EXISTING_EMERG_PHONE=""
if [[ "$USER_HTTP" == "200" ]]; then
  USER_DOC_EXISTS="true"
  EXISTING_NAME="$(jq -r '.fields.name.stringValue // empty' <<<"$USER_BODY")"
  EXISTING_PHONE="$(jq -r '.fields.phone.stringValue // empty' <<<"$USER_BODY")"
  EXISTING_EMERG_NAME="$(jq -r '.fields.emergencyContactName.stringValue // empty' <<<"$USER_BODY")"
  EXISTING_EMERG_PHONE="$(jq -r '.fields.emergencyContactPhone.stringValue // empty' <<<"$USER_BODY")"
fi

DEFAULT_NAME="${EXISTING_NAME:-${AUTH_DISPLAY_NAME:-${EMAIL%@*}}}"
echo "Found account  : ${DEFAULT_NAME} <${EMAIL}> (uid=${USER_UID})"

# 3. Role, unit, and contact details
while [[ "$ROLE" != "owner" && "$ROLE" != "tenant" ]]; do
  if [[ -n "$ROLE" ]]; then
    echo "  Error: role must be either 'owner' or 'tenant'." >&2
  fi
  read -r -p "Role (owner / tenant): " ROLE
  ROLE="$(printf '%s' "$ROLE" | tr '[:upper:]' '[:lower:]')"
done

[[ -z "$UNIT_NUMBER" ]] && UNIT_NUMBER="$(prompt_required "Unit number (e.g. 101)")"

if [[ "$NAME_PASSED" != "true" ]]; then
  if [[ "$INTERACTIVE" == "true" ]]; then
    FULL_NAME="$(prompt_required "Contact full name" "$DEFAULT_NAME")"
  else
    FULL_NAME="$DEFAULT_NAME"
  fi
fi
[[ -z "$FULL_NAME" ]] && FULL_NAME="$DEFAULT_NAME"

if [[ "$PHONE_PASSED" != "true" ]]; then
  if [[ "$INTERACTIVE" == "true" ]]; then
    PHONE="$(prompt_optional "Contact phone" "$EXISTING_PHONE")"
  else
    PHONE="$EXISTING_PHONE"
  fi
fi

if [[ "$EMERGENCY_NAME_PASSED" != "true" ]]; then
  if [[ "$INTERACTIVE" == "true" ]]; then
    EMERGENCY_NAME="$(prompt_optional "Emergency contact name" "$EXISTING_EMERG_NAME")"
  else
    EMERGENCY_NAME="$EXISTING_EMERG_NAME"
  fi
fi

if [[ "$EMERGENCY_PHONE_PASSED" != "true" ]]; then
  if [[ "$INTERACTIVE" == "true" ]]; then
    EMERGENCY_PHONE="$(prompt_optional "Emergency contact phone" "$EXISTING_EMERG_PHONE")"
  else
    EMERGENCY_PHONE="$EXISTING_EMERG_PHONE"
  fi
fi

# 4. Check existing member & existing unit documents
MEMBER_HTTP="$(curl -sS -o /dev/null -w '%{http_code}' \
  -H "Authorization: Bearer ${ACCESS_TOKEN}" \
  -H "x-goog-user-project: ${PROJECT_ID}" \
  "${FS_BASE}/properties/${PROPERTY_ID}/members/${USER_UID}")"
MEMBER_EXISTS="false"
[[ "$MEMBER_HTTP" == "200" ]] && MEMBER_EXISTS="true"

UNIT_QUERY_PAYLOAD="$(jq -n --arg unit "$UNIT_NUMBER" '{
  structuredQuery: {
    from: [{ collectionId: "units" }],
    where: {
      fieldFilter: {
        field: { fieldPath: "unitNumber" },
        op: "EQUAL",
        value: { stringValue: $unit }
      }
    },
    limit: 1
  }
}')"

UNIT_QUERY_RESP="$(curl -sS -X POST "${FS_BASE}/properties/${PROPERTY_ID}:runQuery" \
  -H "Authorization: Bearer ${ACCESS_TOKEN}" \
  -H "x-goog-user-project: ${PROJECT_ID}" \
  -H "Content-Type: application/json" \
  -d "$UNIT_QUERY_PAYLOAD")"

EXISTING_UNIT_NAME="$(jq -r '.[0].document.name // empty' <<<"$UNIT_QUERY_RESP")"
EXISTING_UNIT_OWNER_UID="$(jq -r '.[0].document.fields.ownerUid.stringValue // empty' <<<"$UNIT_QUERY_RESP")"
EXISTING_UNIT_TENANT_UID="$(jq -r '.[0].document.fields.residentUid.stringValue // empty' <<<"$UNIT_QUERY_RESP")"

if [[ "$SKIP_UNIT_SYNC" != "true" && -n "$EXISTING_UNIT_NAME" ]]; then
  if [[ "$ROLE" == "owner" && "$EXISTING_UNIT_TENANT_UID" == "$USER_UID" ]]; then
    echo "Error: Unit '${UNIT_NUMBER}' already has this UID assigned as tenant. Owner and tenant must be different accounts." >&2
    exit 1
  fi
  if [[ "$ROLE" == "tenant" && "$EXISTING_UNIT_OWNER_UID" == "$USER_UID" ]]; then
    echo "Error: Unit '${UNIT_NUMBER}' already has this UID assigned as owner. Owner and tenant must be different accounts." >&2
    exit 1
  fi
fi

if [[ "$SKIP_UNIT_SYNC" != "true" && -z "$EXISTING_UNIT_NAME" && "$ROLE" == "owner" ]]; then
  if [[ -z "$FLOOR" ]]; then
    if [[ "$INTERACTIVE" == "true" ]]; then
      FLOOR="$(prompt_required "Unit floor" "1")"
    else
      FLOOR="1"
    fi
  fi
  if [[ -z "$MONTHLY_DUES" ]]; then
    if [[ "$INTERACTIVE" == "true" ]]; then
      MONTHLY_DUES="$(prompt_required "Monthly HOA dues" "0")"
    else
      MONTHLY_DUES="0"
    fi
  fi
fi

# 5. Build atomic Firestore :commit writes
WRITES_JSON="[]"

# 5a. Member write
if [[ "$MEMBER_EXISTS" == "true" ]]; then
  MEMBER_WRITE="$(jq -n \
    --arg docName "${DOC_PREFIX}/properties/${PROPERTY_ID}/members/${USER_UID}" \
    --arg uid "$USER_UID" \
    --arg name "${FULL_NAME:0:120}" \
    --arg email "${EMAIL:0:200}" \
    --arg phone "${PHONE:0:30}" \
    --arg role "$ROLE" \
    --arg unit "${UNIT_NUMBER:0:32}" \
    '{
      update: {
        name: $docName,
        fields: {
          uid:        { stringValue: $uid },
          name:       { stringValue: $name },
          email:      { stringValue: $email },
          phone:      { stringValue: $phone },
          role:       { stringValue: $role },
          unitNumber: { stringValue: $unit },
          status:     { stringValue: "active" }
        }
      },
      updateMask: { fieldPaths: ["uid", "name", "email", "phone", "role", "unitNumber", "status"] }
    }')"
else
  MEMBER_WRITE="$(jq -n \
    --arg docName "${DOC_PREFIX}/properties/${PROPERTY_ID}/members/${USER_UID}" \
    --arg uid "$USER_UID" \
    --arg name "${FULL_NAME:0:120}" \
    --arg email "${EMAIL:0:200}" \
    --arg phone "${PHONE:0:30}" \
    --arg role "$ROLE" \
    --arg unit "${UNIT_NUMBER:0:32}" \
    '{
      update: {
        name: $docName,
        fields: {
          uid:        { stringValue: $uid },
          name:       { stringValue: $name },
          email:      { stringValue: $email },
          phone:      { stringValue: $phone },
          role:       { stringValue: $role },
          unitNumber: { stringValue: $unit },
          status:     { stringValue: "active" }
        }
      },
      updateTransforms: [
        { fieldPath: "joinedAt", setToServerValue: "REQUEST_TIME" }
      ]
    }')"
fi
WRITES_JSON="$(jq --argjson w "$MEMBER_WRITE" '. + [$w]' <<<"$WRITES_JSON")"

# 5b. User profile write
if [[ "$USER_DOC_EXISTS" == "true" ]]; then
  USER_WRITE="$(jq -n \
    --arg docName "${DOC_PREFIX}/users/${USER_UID}" \
    --arg name "${FULL_NAME:0:120}" \
    --arg email "${EMAIL:0:200}" \
    --arg phone "${PHONE:0:30}" \
    --arg emergName "${EMERGENCY_NAME:0:120}" \
    --arg emergPhone "${EMERGENCY_PHONE:0:30}" \
    --arg propId "$PROPERTY_ID" \
    '{
      update: {
        name: $docName,
        fields: (
          {
            name:  { stringValue: $name },
            email: { stringValue: $email },
            phone: { stringValue: $phone }
          }
          + (if $emergName != "" then { emergencyContactName: { stringValue: $emergName } } else {} end)
          + (if $emergPhone != "" then { emergencyContactPhone: { stringValue: $emergPhone } } else {} end)
        )
      },
      updateMask: {
        fieldPaths: (
          ["name", "email", "phone"]
          + (if $emergName != "" then ["emergencyContactName"] else [] end)
          + (if $emergPhone != "" then ["emergencyContactPhone"] else [] end)
        )
      },
      updateTransforms: [
        {
          fieldPath: "propertyIds",
          appendMissingElements: { values: [{ stringValue: $propId }] }
        },
        { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }
      ]
    }')"
else
  USER_WRITE="$(jq -n \
    --arg docName "${DOC_PREFIX}/users/${USER_UID}" \
    --arg name "${FULL_NAME:0:120}" \
    --arg email "${EMAIL:0:200}" \
    --arg phone "${PHONE:0:30}" \
    --arg emergName "${EMERGENCY_NAME:0:120}" \
    --arg emergPhone "${EMERGENCY_PHONE:0:30}" \
    --arg propId "$PROPERTY_ID" \
    '{
      update: {
        name: $docName,
        fields: (
          {
            name:        { stringValue: $name },
            email:       { stringValue: $email },
            phone:       { stringValue: $phone },
            propertyIds: { arrayValue: { values: [{ stringValue: $propId }] } }
          }
          + (if $emergName != "" then { emergencyContactName: { stringValue: $emergName } } else {} end)
          + (if $emergPhone != "" then { emergencyContactPhone: { stringValue: $emergPhone } } else {} end)
        )
      },
      updateTransforms: [
        { fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" },
        { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" }
      ]
    }')"
fi
WRITES_JSON="$(jq --argjson w "$USER_WRITE" '. + [$w]' <<<"$WRITES_JSON")"

# 5c. Unit sync write
UNIT_ACTION_SUMMARY="Skipped (--skip-unit-sync)"
if [[ "$SKIP_UNIT_SYNC" != "true" ]]; then
  if [[ -n "$EXISTING_UNIT_NAME" ]]; then
    UNIT_ID_SHORT="${EXISTING_UNIT_NAME##*/}"
    if [[ "$ROLE" == "owner" ]]; then
      UNIT_WRITE="$(jq -n \
        --arg docName "$EXISTING_UNIT_NAME" \
        --arg uid "$USER_UID" \
        --arg name "${FULL_NAME:0:120}" \
        --arg email "${EMAIL:0:200}" \
        --arg phone "${PHONE:0:30}" \
        --arg floor "$FLOOR" \
        --arg dues "$MONTHLY_DUES" \
        '{
          update: {
            name: $docName,
            fields: (
              {
                ownerUid:   { stringValue: $uid },
                ownerName:  { stringValue: $name },
                ownerEmail: { stringValue: $email },
                ownerPhone: { stringValue: $phone }
              }
              + (if $floor != "" then { floor: { integerValue: $floor } } else {} end)
              + (if $dues != "" then { monthlyHoaDues: { doubleValue: ($dues | tonumber) } } else {} end)
            )
          },
          updateMask: {
            fieldPaths: (
              ["ownerUid", "ownerName", "ownerEmail", "ownerPhone"]
              + (if $floor != "" then ["floor"] else [] end)
              + (if $dues != "" then ["monthlyHoaDues"] else [] end)
            )
          }
        }')"
      UNIT_ACTION_SUMMARY="Updated existing Unit ${UNIT_NUMBER} owner (${UNIT_ID_SHORT})"
    else
      UNIT_WRITE="$(jq -n \
        --arg docName "$EXISTING_UNIT_NAME" \
        --arg uid "$USER_UID" \
        --arg name "${FULL_NAME:0:120}" \
        --arg email "${EMAIL:0:200}" \
        --arg phone "${PHONE:0:30}" \
        '{
          update: {
            name: $docName,
            fields: {
              residentUid:   { stringValue: $uid },
              residentName:  { stringValue: $name },
              residentEmail: { stringValue: $email },
              residentPhone: { stringValue: $phone }
            }
          },
          updateMask: { fieldPaths: ["residentUid", "residentName", "residentEmail", "residentPhone"] }
        }')"
      UNIT_ACTION_SUMMARY="Updated existing Unit ${UNIT_NUMBER} tenant (${UNIT_ID_SHORT})"
    fi
    WRITES_JSON="$(jq --argjson w "$UNIT_WRITE" '. + [$w]' <<<"$WRITES_JSON")"
  elif [[ "$ROLE" == "owner" ]]; then
    NEW_UNIT_ID="$(LC_ALL=C tr -dc 'A-Za-z0-9' </dev/urandom | head -c 20)"
    UNIT_WRITE="$(jq -n \
      --arg docName "${DOC_PREFIX}/properties/${PROPERTY_ID}/units/${NEW_UNIT_ID}" \
      --arg unit "${UNIT_NUMBER:0:32}" \
      --arg floor "${FLOOR:-1}" \
      --arg uid "$USER_UID" \
      --arg name "${FULL_NAME:0:120}" \
      --arg email "${EMAIL:0:200}" \
      --arg phone "${PHONE:0:30}" \
      --arg dues "${MONTHLY_DUES:-0}" \
      '{
        update: {
          name: $docName,
          fields: {
            unitNumber:     { stringValue: $unit },
            floor:          { integerValue: $floor },
            ownerUid:       { stringValue: $uid },
            ownerName:      { stringValue: $name },
            ownerEmail:     { stringValue: $email },
            ownerPhone:     { stringValue: $phone },
            residentUid:    { stringValue: "" },
            residentName:   { stringValue: "" },
            residentEmail:  { stringValue: "" },
            residentPhone:  { stringValue: "" },
            monthlyHoaDues: { doubleValue: ($dues | tonumber) }
          }
        }
      }')"
    WRITES_JSON="$(jq --argjson w "$UNIT_WRITE" '. + [$w]' <<<"$WRITES_JSON")"
    UNIT_ACTION_SUMMARY="Created Unit ${UNIT_NUMBER} with owner (${NEW_UNIT_ID})"
  else
    UNIT_ACTION_SUMMARY="Unit ${UNIT_NUMBER} does not exist yet — member linked, but link/create the unit's owner first so the tenant appears on the unit record."
  fi
fi

# 5d. Mark matching pending propertyInvites as accepted
INVITE_QUERY_PAYLOAD="$(jq -n --arg propId "$PROPERTY_ID" --arg email "$EMAIL" '{
  structuredQuery: {
    from: [{ collectionId: "propertyInvites" }],
    where: {
      compositeFilter: {
        op: "AND",
        filters: [
          { fieldFilter: { field: { fieldPath: "propertyId" }, op: "EQUAL", value: { stringValue: $propId } } },
          { fieldFilter: { field: { fieldPath: "email" }, op: "EQUAL", value: { stringValue: $email } } },
          { fieldFilter: { field: { fieldPath: "status" }, op: "EQUAL", value: { stringValue: "pending" } } }
        ]
      }
    },
    limit: 10
  }
}')"

INVITE_QUERY_RESP="$(curl -sS -X POST "${FS_BASE}:runQuery" \
  -H "Authorization: Bearer ${ACCESS_TOKEN}" \
  -H "x-goog-user-project: ${PROJECT_ID}" \
  -H "Content-Type: application/json" \
  -d "$INVITE_QUERY_PAYLOAD")"

ACCEPTED_INVITES=0
while IFS= read -r inv_doc_name; do
  [[ -z "$inv_doc_name" ]] && continue
  INV_WRITE="$(jq -n --arg docName "$inv_doc_name" '{
    update: { name: $docName, fields: { status: { stringValue: "accepted" } } },
    updateMask: { fieldPaths: ["status"] }
  }')"
  WRITES_JSON="$(jq --argjson w "$INV_WRITE" '. + [$w]' <<<"$WRITES_JSON")"
  ACCEPTED_INVITES=$((ACCEPTED_INVITES + 1))
done < <(jq -r '.[].document.name // empty' <<<"$INVITE_QUERY_RESP")

COMMIT_PAYLOAD="$(jq -n --argjson writes "$WRITES_JSON" '{writes: $writes}')"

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
  exit 1
fi

# Optionally sync Firebase Auth displayName if updated or missing
if [[ "$NAME_PASSED" == "true" || -z "$AUTH_DISPLAY_NAME" ]]; then
  UPDATE_AUTH_BODY="$(jq -n --arg uid "$USER_UID" --arg displayName "${FULL_NAME:0:120}" '{localId: $uid, displayName: $displayName}')"
  curl -sS -X POST "${IDP_BASE}/accounts:update" \
    -H "Authorization: Bearer ${ACCESS_TOKEN}" \
    -H "x-goog-user-project: ${PROJECT_ID}" \
    -H "Content-Type: application/json" \
    -d "$UPDATE_AUTH_BODY" >/dev/null || true
fi

echo ""
echo "Account linked successfully!"
echo ""
echo "  Property    : ${PROPERTY_NAME:-$PROPERTY_ID} (${PROPERTY_ID})"
echo "  User UID    : ${USER_UID}"
echo "  Name        : ${FULL_NAME}"
echo "  Email       : ${EMAIL}"
echo "  Phone       : ${PHONE:-"(none)"}"
if [[ -n "$EMERGENCY_NAME" || -n "$EMERGENCY_PHONE" ]]; then
  echo "  Emergency   : ${EMERGENCY_NAME:-"(none)"} · ${EMERGENCY_PHONE:-"(none)"}"
fi
echo "  Role        : ${ROLE}"
echo "  Unit        : ${UNIT_NUMBER}"
echo "  Unit Sync   : ${UNIT_ACTION_SUMMARY}"
if [[ "$ACCEPTED_INVITES" -gt 0 ]]; then
  echo "  Invites     : Marked ${ACCEPTED_INVITES} pending invite(s) as accepted"
fi
echo ""
