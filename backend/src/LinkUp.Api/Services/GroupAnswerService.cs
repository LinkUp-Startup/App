using LinkUp.Api.Data;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace LinkUp.Api.Services;

public sealed class GroupAnswerService(AppDbContext db, IGroupVoteService votes, TimeProvider clock) : IGroupAnswerService
{
    public async Task<GroupAnswersDto?> GetAsync(
        Guid userId, Guid groupId, Guid roundId, CancellationToken cancellationToken) =>
        await votes.GetResultsAsync(userId, groupId, roundId, cancellationToken) is { } results
            ? await AnswersAsync(userId, groupId, roundId, VoteRules.ChosenPlan(results), cancellationToken)
            : null;

    public async Task<AnswerResult> AnswerAsync(
        Guid userId, Guid groupId, Guid roundId, bool going, CancellationToken cancellationToken)
    {
        // The same lock as voting and changing members, so the chosen plan can't change while the answer is stored.
        await using var transaction = await LockAsync(groupId, cancellationToken);
        if (await votes.GetResultsAsync(userId, groupId, roundId, cancellationToken) is not { } results)
            return new AnswerResult.RoundNotFound();
        if (VoteRules.ChosenPlan(results) is not { } chosenPlanId) return new AnswerResult.NoChosenPlan();

        var planId = await db.Plans
            .Where(p => p.GroupPlanRoundId == roundId && (p.SourcePlanId ?? p.Id) == chosenPlanId)
            .Select(p => p.Id)
            .FirstAsync(cancellationToken);
        var answer = await db.GroupPlanAnswers.SingleOrDefaultAsync(
            a => a.GroupPlanRoundId == roundId && a.UserId == userId, cancellationToken);
        var now = clock.GetUtcNow();
        if (answer is null)
        {
            db.GroupPlanAnswers.Add(new GroupPlanAnswer
            {
                GroupPlanRoundId = roundId, UserId = userId, PlanId = planId, Going = going, CreatedAt = now, UpdatedAt = now,
            });
        }
        else if (answer.PlanId != planId || answer.Going != going)
        {
            answer.PlanId = planId;
            answer.Going = going;
            answer.UpdatedAt = now;
        }

        await db.SaveChangesAsync(cancellationToken);
        await transaction.CommitAsync(cancellationToken);
        return new AnswerResult.Done(await AnswersAsync(userId, groupId, roundId, chosenPlanId, cancellationToken));
    }

    private async Task<GroupAnswersDto> AnswersAsync(
        Guid userId, Guid groupId, Guid roundId, Guid? chosenPlanId, CancellationToken cancellationToken)
    {
        var members = await (
                from m in db.GroupMembers.AsNoTracking()
                where m.GroupId == groupId
                join u in db.Users on m.UserId equals u.Id
                select new { m.UserId, u.DisplayName, m.Role, m.JoinedAt })
            .ToListAsync(cancellationToken);

        // Only the answers about the plan that is the chosen one now
        var answers = await (
                from a in db.GroupPlanAnswers.AsNoTracking()
                where a.GroupPlanRoundId == roundId
                join p in db.Plans on a.PlanId equals p.Id
                where (p.SourcePlanId ?? p.Id) == chosenPlanId
                select new { a.UserId, a.Going })
            .ToDictionaryAsync(a => a.UserId, a => (bool?)a.Going, cancellationToken);

        // The same order as the group's members (see GroupService.GetAsync)
        var listed = members
            .OrderBy(m => m.Role == GroupRole.Owner ? 0 : 1)
            .ThenBy(m => m.JoinedAt)
            .ThenBy(m => m.DisplayName, StringComparer.OrdinalIgnoreCase)
            .Select(m => new MemberAnswerDto(m.UserId, m.DisplayName, answers.GetValueOrDefault(m.UserId)))
            .ToList();

        return new GroupAnswersDto(
            roundId, chosenPlanId, listed.Count(m => m.Going == true), answers.GetValueOrDefault(userId), listed);
    }

    // Changes in the same group run one after the other (the same key as GroupService).
    private async Task<IDbContextTransaction> LockAsync(Guid groupId, CancellationToken cancellationToken)
    {
        var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        var key = $"group:{groupId}";
        await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({key}, 0))", cancellationToken);
        return transaction;
    }
}
