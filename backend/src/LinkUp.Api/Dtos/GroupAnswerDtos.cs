using System.Text.Json.Serialization;

namespace LinkUp.Api.Dtos;

/// <summary>Whether you are going to the group's chosen plan.</summary>
public sealed record AnswerPlanRequest(
    // Required so a request that leaves it out gets a 400 instead of counting as "not going".
    [property: JsonRequired] bool Going);

/// <summary>A member of the group and their answer.</summary>
public sealed record MemberAnswerDto(
    Guid UserId,
    string DisplayName,
    // Null if they haven't answered
    bool? Going);

/// <summary>Who is going to the plan the group chose in a round. Only members still in the group are listed.</summary>
public sealed record GroupAnswersDto(
    Guid RoundId,
    // The plan the answers are about: the only winner of a closed vote. Null while the vote is open, after a tie and
    // when nobody voted; there is nothing to answer then.
    Guid? ChosenPlanId,
    int GoingCount,
    // The caller's own answer; null if they haven't answered
    bool? MyAnswer,
    // Every member, the owner first, also those who haven't answered
    IReadOnlyList<MemberAnswerDto> Members);
