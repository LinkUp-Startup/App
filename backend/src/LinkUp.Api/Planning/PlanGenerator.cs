using LinkUp.Api.Ai;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using LinkUp.Api.Options;
using LinkUp.Api.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Options;

namespace LinkUp.Api.Planning;

/// <summary>
/// Turns preferences into plans: filters the venue database, lets the plan service combine the remaining venues,
/// and reports the expected failures as results. Used for solo plans and group plans alike.
/// </summary>
public sealed class PlanGenerator(
    IPlanService planService, IVenueFilteringService venueFilteringService, IPlanCostService costs,
    IOptions<PlanGenerationOptions> options, IWeatherForecastService weather)
{
    public Task<PlanGenerationResult> GenerateAsync(
        NightPreferencesDto preferences, CancellationToken cancellationToken) =>
        GenerateAsync(preferences, null, cancellationToken);

    /// <param name="taste">
    /// What the person's ratings say (#340), or null for a guest and for group plans. Venues they disliked are left
    /// out of what the plan service gets, but never so many that fewer than the minimum remain.
    /// </param>
    public Task<PlanGenerationResult> GenerateAsync(
        NightPreferencesDto preferences, TasteProfile? taste, CancellationToken cancellationToken) =>
        GenerateAsync(preferences, taste, null, cancellationToken);

    /// <param name="tweak">
    /// What the person asked for when they regenerate their plans (#361), or null. It narrows the venues (a lower
    /// budget, a shorter distance, the venues they already saw left out), but never so far that fewer than the
    /// minimum remain: then the request is planned as it was.
    /// </param>
    /// <summary>
    /// With more than one activity selected a night is at least two stops: one venue doing it all is dropped, as the
    /// prompt asks. Kept only while at least the minimum number of plans remain, so this never fails a request.
    /// With <paramref name="strict"/> (a tweak) it is dropped whatever remains: a tweaked night that is one cheap
    /// venue is not a cheaper night, it is less night, and the person keeps the plans they have instead.
    /// </summary>
    public static List<PlanDto> WithEnoughStops(List<PlanDto> plans, NightPreferencesDto preferences, bool strict = false)
    {
        if (preferences.Activities.Count < 2) return plans;
        var full = plans.Where(plan => plan.Items.Count >= 2).ToList();
        return strict || full.Count >= PlanValidator.MinPlans ? full : plans;
    }

    public async Task<PlanGenerationResult> GenerateAsync(
        NightPreferencesDto preferences, TasteProfile? taste, PlanTweak? tweak, CancellationToken cancellationToken)
    {
        var minimum = options.Value.MinimumCandidateCount;
        // A plan with an unpriced venue can't be checked against the budget (#50) and is always rejected, so
        // unpriced venues never reach the AI: no tokens spent on plans that can't be returned, and a request that
        // only matches unpriced venues gets the clear 422 instead of a 502 after the AI.
        async Task<List<Venue>> PricedCandidatesAsync(NightPreferencesDto forFiltering)
        {
            var filtered = forFiltering.StartLocation is { } start
                ? await venueFilteringService.FilterAsync(forFiltering, start.Latitude, start.Longitude, cancellationToken)
                : await venueFilteringService.FilterAsync(forFiltering, cancellationToken);
            return filtered.Where(venue => PlanBudgetValidation.IsPriced(venue, costs)).ToList();
        }

        var candidates = await PricedCandidatesAsync(tweak?.NarrowedFor(preferences) ?? preferences);
        // The tweak only narrows what already works: with too few venues left, plan the request as it was.
        if (tweak is not null && candidates.Count < minimum) candidates = await PricedCandidatesAsync(preferences);
        if (candidates.Count < minimum)
            return new PlanGenerationResult.TooFewCandidates(CandidateProblem(preferences, candidates.Count, minimum));

        var forecast = await weather.GetForecastAsync(preferences.StartTime, preferences.EndTime, cancellationToken);
        var outdoor = OutdoorAvailability.FromForecast(forecast);
        if (outdoor is not null)
        {
            candidates.RemoveAll(v => OutdoorAvailability.NeedsDryWeather(v) &&
                outdoor.DrySlot(v, preferences.StartTime, preferences.EndTime) is null);
            if (candidates.Count < minimum)
            {
                var problem = CandidateProblem(preferences, candidates.Count, minimum);
                problem.Detail = "Too few venues have indoor space or a confirmed dry opening slot. Try another time.";
                return new PlanGenerationResult.TooFewCandidates(problem);
            }
        }

        // After the check above, so a dislike never turns a request that has enough venues into a 422.
        if (taste is not null) candidates = taste.WithoutDisliked(candidates, minimum).ToList();
        // Venues the person already saw are left out the same way: only while enough others remain.
        List<Venue>? avoided = null;
        if (tweak is { AvoidVenueIds.Count: > 0 })
        {
            var unseen = candidates.Where(v => !tweak.AvoidVenueIds.Contains(v.Id)).ToList();
            if (unseen.Count >= minimum)
            {
                avoided = candidates;
                candidates = unseen;
            }
        }

        try
        {
            IReadOnlyList<PlanDto> plans;
            try
            {
                plans = await planService.GeneratePlansAsync(preferences, candidates, taste, outdoor, tweak, cancellationToken);
            }
            catch (Exception ex) when (tweak is { HasTargets: false } && avoided is not null
                && ex is PlanGenerationException or PlanBudgetException)
            {
                // With the venues already seen left out too few good nights remain (a few are closed at that hour,
                // say). Better to plan again from all the venues than to fail: only a tweak asked for this.
                plans = await planService.GeneratePlansAsync(
                    preferences, avoided, taste, outdoor, tweak with { AvoidVenueIds = new HashSet<int>() }, cancellationToken);
            }
            catch (Exception ex) when (tweak?.HasTargets == true && ex is PlanGenerationException or PlanBudgetException)
            {
                // The targets can't be met together with the budget and the opening hours (three close stops under
                // a low price, say). A tweak never turns a working request into an error: plan again without the
                // numbers, and the plans are still held against what the person saw below.
                try
                {
                    plans = await planService.GeneratePlansAsync(
                        preferences, candidates, taste, outdoor, tweak.WithoutTargets(), cancellationToken);
                }
                catch (Exception again) when (again is PlanGenerationException or PlanBudgetException)
                {
                    // Nothing the AI makes fits: no error either, the person keeps the plans they have.
                    return new PlanGenerationResult.Generated([], NothingBetter: true);
                }
            }

            var shown = WithEnoughStops(
                plans.Select(p => PlanWeather.Apply(p, forecast)).ToList(), preferences, strict: tweak is not null);
            if (tweak is not null && shown.Count == 0) return new PlanGenerationResult.Generated([], NothingBetter: true);
            var tweaked = tweak?.Apply(shown);
            return new PlanGenerationResult.Generated(
                tweaked?.Plans ?? shown, tweaked?.NothingBetter ?? false, tweaked?.TradeOff ?? false);
        }
        catch (PlanBudgetException ex)
        {
            return new PlanGenerationResult.OverBudget(ex.Message);
        }
        catch (AiException)
        {
            // Already logged with the details by the AI client or the plan service.
            return new PlanGenerationResult.Unavailable();
        }
    }

    private static CandidateAvailabilityProblem CandidateProblem(NightPreferencesDto preferences, int count, int minimum)
    {
        var none = count == 0;
        return new CandidateAvailabilityProblem
        {
            Status = StatusCodes.Status422UnprocessableEntity,
            Code = none ? "no_candidates" : "insufficient_candidates",
            Title = none ? "No venues match your preferences." : "Not enough venues match your preferences.",
            Detail = none
                ? "No venues match the selected preferences. A plan cannot be generated."
                : $"Only {count} matching {(count == 1 ? "venue was" : "venues were")} found; at least {minimum} are needed to build a plan.",
            CandidateCount = count,
            MinimumRequired = minimum,
            Suggestion = (preferences.Filters?.HasAny() == true ? "Try turning off some advanced filters. " : "") +
                (preferences.StartLocation is null
                    ? "Try different activities or a wider time window, and check that a transport option is selected."
                    : "Try a larger distance, different activities or a wider time window, and check that a transport option is selected."),
        };
    }
}

public abstract record PlanGenerationResult
{
    public sealed record Generated(
        IReadOnlyList<PlanDto> Plans, bool NothingBetter = false, bool TradeOff = false) : PlanGenerationResult;

    /// <summary>Too few venues match the preferences to build a plan (422).</summary>
    public sealed record TooFewCandidates(CandidateAvailabilityProblem Problem) : PlanGenerationResult;

    /// <summary>No plan fitted the budget (502).</summary>
    public sealed record OverBudget(string Message) : PlanGenerationResult;

    /// <summary>The AI is unavailable or returned no usable plan (502).</summary>
    public sealed record Unavailable : PlanGenerationResult;
}

/// <summary>The HTTP responses for the generation failures, shared by the solo and group endpoints.</summary>
public static class PlanGenerationResponses
{
    public static ActionResult Failure(ControllerBase controller, PlanGenerationResult result) => result switch
    {
        PlanGenerationResult.TooFewCandidates tooFew => controller.UnprocessableEntity(tooFew.Problem),
        PlanGenerationResult.OverBudget overBudget => controller.Problem(
            statusCode: StatusCodes.Status502BadGateway,
            title: "Couldn't generate plans within your budget.",
            detail: overBudget.Message),
        _ => controller.Problem(
            statusCode: StatusCodes.Status502BadGateway,
            title: "Couldn't generate plans right now.",
            detail: "The plan generator is unavailable or returned no usable plan. Try again in a moment."),
    };
}
