using LinkUp.Api.Dtos;

namespace LinkUp.Api.Services;

public interface IUserPreferencesService
{
    /// <summary>Returns null when the account no longer exists.</summary>
    Task<UserPreferencesDto?> GetAsync(Guid userId, CancellationToken cancellationToken);

    /// <summary>Replaces all defaults; returns null when the account no longer exists.</summary>
    Task<UserPreferencesDto?> UpdateAsync(Guid userId, UpdateUserPreferencesRequest request, CancellationToken cancellationToken);

    /// <summary>
    /// The currency to show prices in (#317). Any supported currency for premium; euros for anyone, so an account
    /// whose premium ran out can always switch back.
    /// </summary>
    Task<SetCurrencyResult> SetCurrencyAsync(Guid userId, string currency, CancellationToken cancellationToken);
}

public abstract record SetCurrencyResult
{
    public sealed record Updated(UserDto User) : SetCurrencyResult;

    /// <summary>Not one of <see cref="Currencies.Supported"/>.</summary>
    public sealed record Unsupported : SetCurrencyResult;

    public sealed record PremiumRequired : SetCurrencyResult;

    public sealed record UnknownUser : SetCurrencyResult;
}
