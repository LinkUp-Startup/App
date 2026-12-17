using LinkUp.Api.Data;
using LinkUp.Api.Data.Entities;
using LinkUp.Api.Dtos;
using Microsoft.EntityFrameworkCore;

namespace LinkUp.Api.Services;

public sealed class GroupRatingService(AppDbContext db, IGroupVoteService votes) : IGroupRatingService
{
    public async Task<GroupRatingResult> GetAsync(
        Guid userId, Guid groupId, Guid roundId, CancellationToken cancellationToken)
    {
        // Not found for anyone outside the group, and for a round of another group
        if (await votes.GetResultsAsync(userId, groupId, roundId, cancellationToken) is not { } results)
            return new GroupRatingResult.RoundNotFound();

        var members = await db.GroupMembers.AsNoTracking()
            .Where(m => m.GroupId == groupId)
            .Select(m => new { m.UserId, m.Role })
            .ToListAsync(cancellationToken);
        if (!members.Any(m => m.UserId == userId && m.Role == GroupRole.Owner))
            return new GroupRatingResult.NotTheOwner();
        if (VoteRules.ChosenPlan(results) is not { } planId) return new GroupRatingResult.NoChosenPlan();

        // Each member rates the stops of their own copy of the plan, saved under the id the group's plan has in the
        // app (following it saves it so). Members who left the group no longer count.
        var memberIds = members.Select(m => m.UserId).ToList();
        var perMember = await db.StopRatings.AsNoTracking()
            .Where(r => r.SourcePlanId == planId && memberIds.Contains(r.UserId))
            .GroupBy(r => r.UserId)
            .Select(g => new { Liked = g.Count(r => r.Liked), Rated = g.Count() })
            .ToListAsync(cancellationToken);

        double? average = perMember.Count == 0
            ? null
            : Math.Round(perMember.Average(m => (double)m.Liked / m.Rated), 2, MidpointRounding.AwayFromZero);
        return new GroupRatingResult.Done(
            new GroupRatingDto(roundId, planId, average, perMember.Count, members.Count));
    }
}
