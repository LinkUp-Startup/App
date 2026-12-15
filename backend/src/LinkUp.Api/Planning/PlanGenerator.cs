using LinkUp.Api.Ai;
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
    public async Task<PlanGenerationResult> GenerateAsync(
        NightPreferencesDto preferences, TasteProfile? taste, CancellationToken cancellationToken)
    {
        var filtered = preferences.StartLocation is { } start
            ? await venueFilteringService.FilterAsync(preferences, start.Latitude, start.Longitude, cancellationToken)
            : await venueFilteringService.FilterAsync(preferences, cancellationToken);
        // A plan with an unpriced venue can't be checked against the budget (#50) and is always rejected, so
        // unpriced venues never reach the AI: no tokens spent on plans that can't be returned, and a request that
        // only matches unpriced venues gets the clear 422 instead of a 502 after the AI.
        var candidates = filtered.Where(venue => PlanBudgetValidation.IsPriced(venue, costs)).ToList();
        var minimum = options.Value.MinimumCandidateCount;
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

        try
        {
            var plans = await planService.GeneratePlansAsync(preferences, candidates, taste, outdoor, cancellationToken);
            return new PlanGenerationResult.Generated(plans.Select(p => PlanWeather.Apply(p, forecast)).ToList());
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
    public sealed record Generated(IReadOnlyList<PlanDto> Plans) : PlanGenerationResult;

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
