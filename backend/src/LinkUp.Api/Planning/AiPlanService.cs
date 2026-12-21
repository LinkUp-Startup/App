using LinkUp.Api.Ai;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using LinkUp.Api.Options;
using LinkUp.Api.Services;
using Microsoft.Extensions.Options;

namespace LinkUp.Api.Planning;

/// <summary>Plans combined by the AI from the filtered candidates, then checked against them.</summary>
public sealed class AiPlanService(
    IAiClient ai, IOptions<AiOptions> options, IOptions<PlanGenerationOptions> planOptions,
    ILogger<AiPlanService> logger, IPlanCostService costs)
    : IPlanService
{
    /// <summary>Fewer than <see cref="PlanValidator.MinPlans"/> distinct valid plans gets one more try.</summary>
    public const int MaxAttempts = 2;

    public Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
        NightPreferencesDto preferences, IReadOnlyList<Venue> filtered, CancellationToken cancellationToken) =>
        GeneratePlansAsync(preferences, filtered, null, null, cancellationToken);

    public Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
        NightPreferencesDto preferences, IReadOnlyList<Venue> filtered, TasteProfile? taste,
        OutdoorAvailability? outdoor, CancellationToken cancellationToken) =>
        GeneratePlansAsync(preferences, filtered, taste, outdoor, null, cancellationToken);

    public async Task<IReadOnlyList<PlanDto>> GeneratePlansAsync(
        NightPreferencesDto preferences, IReadOnlyList<Venue> filtered, TasteProfile? taste,
        OutdoorAvailability? outdoor, PlanTweak? tweak, CancellationToken cancellationToken)
    {
        PlanBudgetValidation.ValidatePreferences(preferences);
        // The AI only sees, and may only use, this selection. Venues the person liked are picked more often.
        var candidates = CandidateSelector.Select(
            filtered, preferences.Activities, planOptions.Value.MaxAiCandidates, Random.Shared, taste);
        var request = new AiJsonRequest(
            PlanPrompt.InstructionsFor(tweak), PlanPrompt.BuildInput(preferences, candidates, taste, outdoor, tweak), PlanSchema.Name, PlanSchema.Schema);

        // One deadline for every attempt together, so a retry never pushes past the app's timeout.
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        deadline.CancelAfter(TimeSpan.FromSeconds(options.Value.TotalTimeoutSeconds));

        // Valid plans from every attempt count, so two attempts with one plan each still give two plans (#71).
        var plans = new List<PlanDto>();
        var hasCostFailures = false;
        long inputTokens = 0, outputTokens = 0;
        var requests = 0;
        try
        {
            for (var attempt = 1; attempt <= MaxAttempts; attempt++)
            {
                AiJsonResponse response;
                try
                {
                    response = await ai.CompleteJsonAsync(request, deadline.Token);
                }
                catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
                {
                    logger.LogWarning("Plan generation ({PromptVersion}) timed out after {Seconds} s in attempt {Attempt}/{MaxAttempts}",
                        PlanPrompt.Version, options.Value.TotalTimeoutSeconds, attempt, MaxAttempts);
                    throw new PlanGenerationException("Plan generation timed out.");
                }

                requests++;
                inputTokens += response.Usage.InputTokens;
                outputTokens += response.Usage.OutputTokens;

                if (!PlanSchema.TryParse(response.Json, out var aiPlans, out var error))
                {
                    logger.LogWarning("Plan generation ({PromptVersion}) attempt {Attempt}/{MaxAttempts}: {Error}",
                        PlanPrompt.Version, attempt, MaxAttempts, error);
                    continue;
                }

                var result = PlanValidator.Validate(aiPlans, candidates, preferences, costs, outdoor);
                hasCostFailures |= result.HasCostFailures;
                if (logger.IsEnabled(LogLevel.Information))
                    logger.LogInformation(
                        "Plan generation ({PromptVersion}) attempt {Attempt}/{MaxAttempts}: {Sent} of {Filtered} candidates sent, {Returned} plans from the AI, {Kept} kept",
                        PlanPrompt.Version, attempt, MaxAttempts, candidates.Count, filtered.Count, aiPlans.Count, result.Plans.Count);
                if (result.Problems.Count > 0)
                    logger.LogWarning("Plan generation ({PromptVersion}) repaired the AI output: {Problems}",
                        PlanPrompt.Version, string.Join("; ", result.Problems));

                foreach (var plan in result.Plans)
                {
                    var key = PlanValidator.VenueKey(plan);
                    if (plans.Count < PlanValidator.MaxPlans && plans.All(p => PlanValidator.VenueKey(p) != key))
                        plans.Add(plan);
                }

                if (plans.Count >= PlanValidator.MinPlans)
                    return plans;
            }

            logger.LogWarning("Plan generation ({PromptVersion}) gave up with {Count} distinct plan(s), {Min} needed",
                PlanPrompt.Version, plans.Count, PlanValidator.MinPlans);
            if (hasCostFailures)
                throw new PlanBudgetException(
                    $"The generator could not produce enough fully priced plans within your budget after {MaxAttempts} attempts. " +
                    "Try different activities or a higher budget.");
            throw new PlanGenerationException(
                $"The AI returned {plans.Count} usable plan(s) in {MaxAttempts} attempts; at least {PlanValidator.MinPlans} are needed.");
        }
        finally
        {
            LogCost(requests, inputTokens, outputTokens, plans.Count, tweak);
        }
    }

    /// <summary>
    /// One line for the whole generation, retries included: what a night of plans costs, and what each plan costs
    /// (#362). The prompt versions are compared with these numbers, and the Sprint 0 estimate is checked against them.
    /// </summary>
    private void LogCost(int requests, long inputTokens, long outputTokens, int plans, PlanTweak? tweak)
    {
        if (requests == 0 || !logger.IsEnabled(LogLevel.Information)) return;
        var cost = options.Value.EstimateCost(inputTokens, outputTokens);
        var perPlan = plans > 0 ? cost / plans : 0m;
        var tokensPerPlan = plans > 0 ? (inputTokens + outputTokens) / plans : 0;
        logger.LogInformation(
            "Plan generation ({PromptVersion}, {Tweak}) cost: {Requests} request(s), {InputTokens} input + {OutputTokens} output tokens, ~${Cost:F5} for {Plans} plan(s), ~${CostPerPlan:F5} and {TokensPerPlan} tokens per plan",
            PlanPrompt.Version, tweak?.Kind.ToString() ?? "none", requests, inputTokens, outputTokens, cost, plans, perPlan, tokensPerPlan);
    }
}

public sealed class PlanGenerationException(string message) : AiException(message);
