/// Pure validation helpers shared across Auth UI and unit tests.
abstract final class AuthValidators {
  static final RegExp _emailRegex = RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$');
  static final RegExp _usernameRegex = RegExp(r'^[a-z0-9_]{3,30}$');

  static bool isValidEmail(String value) =>
      _emailRegex.hasMatch(value.trim());

  static bool isValidPassword(String value) => value.length >= 8;

  static bool isValidUsername(String value) =>
      _usernameRegex.hasMatch(value.trim().toLowerCase());

  static bool isValidDisplayName(String value) => value.trim().length >= 2;
}
