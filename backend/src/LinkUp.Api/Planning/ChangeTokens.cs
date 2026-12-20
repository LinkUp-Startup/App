using LinkUp.Api.Data;
using LinkUp.Api.Data.Entities;
using Microsoft.EntityFrameworkCore;

namespace LinkUp.Api.Planning;

/// <summary>
/// Change tokens (#449): every account gets some each month to change its plans (less walking, cheaper or something
/// different), since every change is another AI request. A free account gets 1, a premium account 15. They come back
/// at the start of each month, Lleida time. What is stored is how many were spent in which month, so the balance is
/// the allowance of the account right now minus that, and a month that has passed counts as nothing spent.
/// </summary>
public static class ChangeTokens
{
    public const int FreePerMonth = 1;
    public const int PremiumPerMonth = 15;

    /// <summary>The first day of the month it is in Lleida at <paramref name="now"/>.</summary>
    public static DateOnly MonthOf(DateTimeOffset now)
    {
        var local = TimeZoneInfo.ConvertTime(now, VenueQueries.VenueTimeZone);
        return new DateOnly(local.Year, local.Month, 1);
    }

    public static int Allowance(User user, DateTimeOffset now) => Allowance(user.PremiumUntil > now);

    public static int Allowance(bool isPremium) => isPremium ? PremiumPerMonth : FreePerMonth;

    /// <summary>The tokens an account can still spend this month.</summary>
    public static int Left(User user, DateTimeOffset now)
    {
        var spent = user.ChangeTokensMonth == MonthOf(now) ? user.ChangeTokensUsed : 0;
        return Math.Max(0, Allowance(user, now) - spent);
    }
}

public abstract record SpendTokenResult
{
    /// <summary>One token was spent; <see cref="Left"/> remain this month.</summary>
    public sealed record Spent(int Left) : SpendTokenResult;

    /// <summary>The account has none left this month. <see cref="IsPremium"/> says which allowance it had.</summary>
    public sealed record NoneLeft(bool IsPremium) : SpendTokenResult;

    public sealed record UnknownAccount : SpendTokenResult;
}

public interface IChangeTokenService
{
    /// <summary>
    /// Takes one token, once even when several requests arrive at the same moment, so an account can never spend more
    /// than it has.
    /// </summary>
    Task<SpendTokenResult> SpendAsync(Guid userId, CancellationToken cancellationToken);

    /// <summary>Gives back a token taken for a change that failed, so the person doesn't pay for an error.</summary>
    Task RefundAsync(Guid userId, CancellationToken cancellationToken);
}

public sealed class ChangeTokenService(AppDbContext db, TimeProvider time) : IChangeTokenService
{
    public async Task<SpendTokenResult> SpendAsync(Guid userId, CancellationToken cancellationToken)
    {
        var now = time.GetUtcNow();
        var premiumUntil = await db.Users.Where(u => u.Id == userId)
            .Select(u => new { u.PremiumUntil }).SingleOrDefaultAsync(cancellationToken);
        if (premiumUntil is null) return new SpendTokenResult.UnknownAccount();

        var isPremium = premiumUntil.PremiumUntil > now;
        var allowance = ChangeTokens.Allowance(isPremium);
        var month = ChangeTokens.MonthOf(now);

        // A new month starts with nothing spent.
        await db.Users.Where(u => u.Id == userId && (u.ChangeTokensMonth == null || u.ChangeTokensMonth != month))
            .ExecuteUpdateAsync(s => s
                .SetProperty(u => u.ChangeTokensUsed, 0)
                .SetProperty(u => u.ChangeTokensMonth, month), cancellationToken);

        // One statement checks the balance and takes the token, so two requests can't both take the last one.
        var spent = await db.Users.Where(u => u.Id == userId && u.ChangeTokensMonth == month && u.ChangeTokensUsed < allowance)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.ChangeTokensUsed, u => u.ChangeTokensUsed + 1), cancellationToken);
        if (spent == 0) return new SpendTokenResult.NoneLeft(isPremium);

        var used = await db.Users.Where(u => u.Id == userId).Select(u => u.ChangeTokensUsed).SingleAsync(cancellationToken);
        return new SpendTokenResult.Spent(Math.Max(0, allowance - used));
    }

    public async Task RefundAsync(Guid userId, CancellationToken cancellationToken)
    {
        var month = ChangeTokens.MonthOf(time.GetUtcNow());
        await db.Users.Where(u => u.Id == userId && u.ChangeTokensMonth == month && u.ChangeTokensUsed > 0)
            .ExecuteUpdateAsync(s => s.SetProperty(u => u.ChangeTokensUsed, u => u.ChangeTokensUsed - 1), cancellationToken);
    }
}
