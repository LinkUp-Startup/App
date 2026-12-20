using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;

namespace LinkUp.Api.Dtos;

/// <summary>Limits are checked on the server; the app's forms should mirror them.</summary>
public static class AuthLimits
{
    public const int EmailMaxLength = 254; // RFC 5321 maximum address length
    public const int PasswordMinLength = 8;
    public const int PasswordMaxLength = 128; // caps the work a single hash can cost
    public const int DisplayNameMaxLength = 50;
}

public sealed record RegisterRequest(
    [property: JsonRequired] [Required] [EmailAddress] [MaxLength(AuthLimits.EmailMaxLength)] string Email,
    [property: JsonRequired] [Required] [StringLength(AuthLimits.PasswordMaxLength, MinimumLength = AuthLimits.PasswordMinLength)] string Password,
    [property: JsonRequired] [Required] [MaxLength(AuthLimits.DisplayNameMaxLength)] string DisplayName);

public sealed record LoginRequest(
    [property: JsonRequired] [Required] [MaxLength(AuthLimits.EmailMaxLength)] string Email,
    [property: JsonRequired] [Required] [MaxLength(AuthLimits.PasswordMaxLength)] string Password);

/// <summary>
/// What the API reveals about an account. Never includes the password hash. <see cref="IsPremium"/> is true while
/// <see cref="PremiumUntil"/> is in the future. <see cref="Currency"/> is the one the account picked (#317), "EUR"
/// when it never picked one; the app only converts prices while the account is premium. <see cref="ChangeTokensLeft"/>
/// is how many times the account can still change its plans this month (#449): 1 a month for a free account, 15 for a
/// premium one, back at the start of each month in Lleida.
/// </summary>
public sealed record UserDto(
    Guid Id, string Email, string DisplayName, bool IsPremium, DateTimeOffset? PremiumUntil, string Currency,
    int ChangeTokensLeft)
{
    public static UserDto From(Data.Entities.User user, DateTimeOffset now) =>
        new(user.Id, user.Email, user.DisplayName, user.PremiumUntil > now, user.PremiumUntil,
            user.Currency ?? Services.Currencies.Euro, Planning.ChangeTokens.Left(user, now));
}

/// <summary>The currency to show prices in (#317): "EUR", or another of the supported ISO 4217 codes.</summary>
public sealed record SetCurrencyRequest([property: JsonRequired] [Required] string Currency);

/// <summary>Returned by register and login. Send the token as "Authorization: Bearer &lt;accessToken&gt;".</summary>
public sealed record AuthResponse(string AccessToken, DateTimeOffset ExpiresAt, UserDto User);
