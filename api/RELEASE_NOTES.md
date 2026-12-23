# API Release Notes

## User registration and role management

- Added `POST` registration through `type=user&action=register`.
- Validate email and password inputs, reject duplicate email addresses, and return structured `writeErrors` when registration fails.
- Assign new accounts the default `Reader` role. If role assignment fails after signup, remove the newly created account rather than reporting a successful registration.
- Added Identity account lookup, retrieval, deletion, and role/profile update service operations.
- Enforced read-only access for `Reader` users: authenticated readers can retrieve data but cannot use `POST`, `PUT`, or `DELETE` operations to mutate it.
- Added authenticated account deletion for the signed-in user; successful deletion clears the session cookie.
