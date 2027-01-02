export const db_certs = 'certifications'
export const db_journey = 'journey'
export const db_projects = 'projects'
export const db_skills = 'skills'
export const journey_list = 'journey'
export const API_TIMEOUT_SEC = 4
/**
 * Standard API response object containing predefined response templates
 * @type {Object}
 * @property {Object} ok - Successful data retrieval (200)
 * @property {number} ok.sts - HTTP status code
 * @property {string} ok.msg - Response message
 * @property {Object} ok_delete - Successful data deletion (200)
 * @property {Object} ok_not_found - Successful request with no matching data (200)
 * @property {Object} ok_update - Successful data update (200)
 * @property {Object} ok_add - Successful data addition (201)
 * @property {Object} empty - No data available (204)
 * @property {Object} fail - Bad request/invalid input (400)
 * @property {Object} unauth - Unauthorized request (401)
 * @property {Object} operationRefused - Forbidden operation (403)
 * @property {Object} unknown - API endpoint not found (404)
 * @property {Object} conflicts - Conflict detected (409)
 * @property {Object} serverError - Internal server error (500)
 * @constant
 */
export const base_response_object = {
    ok: { sts: 200, msg: `Data retrieved successfully.` },
    ok_delete: { sts: 200, msg: `Data deleted successfully.` },
    ok_not_found: { sts: 200, msg: `No matching data found.` },
    ok_update: { sts: 200, msg: `Data updated successfully.` },
    ok_add: { sts: 201, msg: `Data added successfully.` },
    empty: { sts: 204, msg: `No data available.` },
    fail: {
        sts: 400,
        msg: `Request could not be processed. Please verify your input and try again.`,
    },
    unauth: {
        sts: 401,
        msg: `User is not authenticated. Please log in and try again.`,
    },
    operationRefused: {
        sts: 403,
        msg: `Operation is forbidden. Request could not be processed.`,
    },
    unknown: { sts: 404, msg: `Requested API endpoint not found.` },
    conflicts: {
        sts: 409,
        msg: `The request could not be completed due to a conflict with the current state of the target resource. Please resolve the conflict and try again.`,
    },
    serverError: {
        sts: 500,
        msg: `Internal server error. Please try again later.`,
    },
}
export const DYNID = '&?id='
export const LEVL = 'list_levels'
export const CAT_LIST = 'list_categories'
export const TYPES_LIST = 'list_types'
export const REQ_HEADERS = { 'Content-Type': 'application/json' }
export const ADD = 'add'
export const UPDATE = 'update'
export const DELETE = 'delete'
export const MAX_FILE_SIZE_BYTES = 5 * Math.pow(1024, 2)
export const ALLOWED_FILE_TYPES = [
    'application/pdf',
    'image/jpeg',
    'image/png',
    'image/gif',
]
export const DEFAULT_ROLE = 'Reader'
export const DEFAULT_SIGNUP_FIELDS = { role: DEFAULT_ROLE };
const DEFAULT_GOTRUE_URL =
    'https://aipachub.netlify.app/.netlify/identity'
// `netlify dev --offline` exposes a local (http) identity URL that serves nothing, so login
// would 404. Only honour an override that is https and not localhost.
export const resolveIdentityUrl = url => {
    try {
        const { protocol, hostname } = new URL(url)
        const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(hostname)
        return protocol === 'https:' && !isLocal ? url : DEFAULT_GOTRUE_URL
    } catch {
        return DEFAULT_GOTRUE_URL
    }
}
const BASE_GOTRUE_URL = resolveIdentityUrl(process.env.NETLIFY_IDENTITY_URL)
export const AUTH = {
    APIUrl: BASE_GOTRUE_URL,
    audience: '',
    setCookie: true,
    persistSession: true,
}
export const EMAIL_BLACKLIST = ['@proton', '@protonmail'];
export const ALLOW_FREEMAIL = {
    allowFreemail: true
}
export const UNAUTHORIZED_ROUTES = ['login', 'register', 'user_details'];