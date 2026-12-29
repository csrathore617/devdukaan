using System.Globalization;
using System.Net;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using DevDukaan.Api.Models;
using Microsoft.AspNetCore.WebUtilities;

namespace DevDukaan.Api.Services;

public sealed class CareerPilotJobDiscoveryService
{
    private readonly IConfiguration _configuration;
    private readonly IHttpClientFactory _httpClientFactory;

    public CareerPilotJobDiscoveryService(IConfiguration configuration, IHttpClientFactory httpClientFactory)
    {
        _configuration = configuration;
        _httpClientFactory = httpClientFactory;
    }

    public bool AdzunaConfigured =>
        !string.IsNullOrWhiteSpace(_configuration["Adzuna:AppId"]) &&
        !string.IsNullOrWhiteSpace(_configuration["Adzuna:AppKey"]);

    public bool HunterConfigured => !string.IsNullOrWhiteSpace(_configuration["Hunter:ApiKey"]);

    public async Task<IReadOnlyList<DiscoveredCareerPilotJob>> SearchAsync(
        CareerPilotProfile profile,
        string? location,
        CancellationToken cancellationToken)
    {
        if (!AdzunaConfigured)
        {
            throw new JobProviderException("Adzuna is not configured. Add Adzuna__AppId and Adzuna__AppKey to the API environment.");
        }

        var terms = DeserializeList(profile.SearchKeywordsJson)
            .Concat(DeserializeList(profile.TechnicalSkillsJson))
            .Concat(DeserializeList(profile.ProgrammingLanguagesJson))
            .Concat(DeserializeList(profile.FrameworksJson))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(5)
            .ToArray();
        if (terms.Length == 0)
        {
            throw new JobProviderException("Add skills or job-search keywords to your profile before searching for jobs.");
        }

        var country = (_configuration["Adzuna:Country"] ?? "in").Trim().ToLowerInvariant();
        if (!Regex.IsMatch(country, "^[a-z]{2}$"))
        {
            throw new JobProviderException("Adzuna country must be a two-letter country code.");
        }

        var url = QueryHelpers.AddQueryString(
            $"https://api.adzuna.com/v1/api/jobs/{country}/search/1",
            new Dictionary<string, string?>
            {
                ["app_id"] = _configuration["Adzuna:AppId"],
                ["app_key"] = _configuration["Adzuna:AppKey"],
                ["results_per_page"] = "20",
                ["what"] = string.Join(" ", terms),
                ["where"] = string.IsNullOrWhiteSpace(location) ? null : location.Trim(),
                ["content-type"] = "application/json"
            });

        try
        {
            using var response = await _httpClientFactory.CreateClient("JobProviders")
                .GetAsync(url, cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                throw new JobProviderException($"Adzuna job search failed (HTTP {(int)response.StatusCode}).");
            }

            var result = await response.Content.ReadFromJsonAsync<AdzunaSearchResponse>(
                cancellationToken: cancellationToken);
            return (result?.Results ?? [])
                .Where(job => !string.IsNullOrWhiteSpace(job.Id) &&
                    !string.IsNullOrWhiteSpace(job.Title) &&
                    Uri.TryCreate(job.RedirectUrl, UriKind.Absolute, out var jobUrl) &&
                    jobUrl.Scheme is "http" or "https")
                .Select(job => new DiscoveredCareerPilotJob(
                    job.Id!,
                    "Adzuna",
                    Limit(job.Company?.DisplayName, 200),
                    Limit(StripMarkup(job.Title), 200),
                    Limit(StripMarkup(job.Description), 8000),
                    Limit(job.Location?.DisplayName, 200),
                    job.RedirectUrl!,
                    Limit(string.Join(" ", new[] { job.ContractTime, job.ContractType }.Where(value => !string.IsNullOrWhiteSpace(value))), 80),
                    ExtractRequiredExperience(job.Description),
                    DateTime.TryParse(job.Created, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var created)
                        ? created.ToUniversalTime()
                        : null,
                    CalculateMatch(job.Title, job.Description, terms, profile.TotalYearsExperience)))
                .ToArray();
        }
        catch (JobProviderException)
        {
            throw;
        }
        catch (Exception exception) when (exception is HttpRequestException or TaskCanceledException or JsonException)
        {
            throw new JobProviderException("Could not connect to Adzuna. Please try again later.", exception);
        }
    }

    public async Task<IReadOnlyList<JobContactEmail>> FindGenericCompanyEmailsAsync(
        string domain,
        CancellationToken cancellationToken)
    {
        if (!HunterConfigured)
        {
            throw new JobProviderException("Hunter is not configured. Add Hunter__ApiKey to the API environment.");
        }

        domain = domain.Trim().ToLowerInvariant();
        if (domain.Length > 253 ||
            !Regex.IsMatch(domain, @"^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$"))
        {
            throw new JobProviderException("Enter a valid company domain such as example.com. CareerPilot will not guess domains.");
        }

        var url = QueryHelpers.AddQueryString("https://api.hunter.io/v2/domain-search", new Dictionary<string, string?>
        {
            ["domain"] = domain,
            ["type"] = "generic",
            ["limit"] = "100"
        });
        using var request = new HttpRequestMessage(HttpMethod.Get, url);
        request.Headers.Add("X-API-KEY", _configuration["Hunter:ApiKey"]);

        try
        {
            using var response = await _httpClientFactory.CreateClient("JobProviders")
                .SendAsync(request, cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                throw new JobProviderException($"Hunter domain search failed (HTTP {(int)response.StatusCode}).");
            }

            var result = await response.Content.ReadFromJsonAsync<HunterDomainSearchResponse>(
                cancellationToken: cancellationToken);
            return (result?.Data?.Emails ?? [])
                .Where(email => !string.IsNullOrWhiteSpace(email.Value) &&
                    string.Equals(email.Type, "generic", StringComparison.OrdinalIgnoreCase) &&
                    IsRecruitmentMailbox(email.Value) &&
                    (email.Sources?.Length ?? 0) > 0)
                .Select(email => new JobContactEmail(
                    Limit(email.Value, 256),
                    "Hunter",
                    (email.Sources ?? [])
                        .Where(source => Uri.TryCreate(source.Uri, UriKind.Absolute, out var sourceUri) &&
                            sourceUri.Scheme is "http" or "https")
                        .Select(source => source.Uri!)
                        .Distinct(StringComparer.OrdinalIgnoreCase)
                        .Take(5)
                        .ToArray()))
                .DistinctBy(email => email.Email, StringComparer.OrdinalIgnoreCase)
                .ToArray();
        }
        catch (JobProviderException)
        {
            throw;
        }
        catch (Exception exception) when (exception is HttpRequestException or TaskCanceledException or JsonException)
        {
            throw new JobProviderException("Could not connect to Hunter. Please try again later.", exception);
        }
    }

    private static double CalculateMatch(
        string? title,
        string? description,
        IReadOnlyCollection<string> terms,
        double? candidateExperience)
    {
        var jobTitle = StripMarkup(title);
        var jobText = $"{jobTitle} {StripMarkup(description)}";
        var matches = terms.Count(term => jobText.Contains(term, StringComparison.OrdinalIgnoreCase));
        if (matches == 0) return 0;
        var titleMatches = terms.Count(term => jobTitle.Contains(term, StringComparison.OrdinalIgnoreCase));
        var keywordMatch = 100d * (0.65 * titleMatches + 0.35 * matches) / terms.Count;
        var requiredExperience = ExtractRequiredExperience(description);
        if (requiredExperience.Length == 0 || !candidateExperience.HasValue)
        {
            return Math.Min(99, Math.Round(keywordMatch));
        }

        var experienceMatch = TryGetExperienceRange(requiredExperience, out var minimum, out var maximum)
            ? candidateExperience.Value < minimum
                ? Math.Max(0, 100 - (minimum - candidateExperience.Value) * 20)
                : candidateExperience.Value > maximum
                    ? Math.Max(50, 100 - (candidateExperience.Value - maximum) * 8)
                    : 100
            : 100;
        return Math.Min(99, Math.Round(keywordMatch * 0.8 + experienceMatch * 0.2));
    }

    private static string ExtractRequiredExperience(string? description)
    {
        var text = StripMarkup(description);
        var range = Regex.Match(text, @"(?<!\d)(\d{1,2})\s*(?:-|to)\s*(\d{1,2})\s*(?:years?|yrs?)\b", RegexOptions.IgnoreCase);
        if (range.Success) return $"{range.Groups[1].Value}-{range.Groups[2].Value} years";

        var minimum = Regex.Match(text, @"(?<!\d)(\d{1,2})\s*\+\s*(?:years?|yrs?)\b", RegexOptions.IgnoreCase);
        if (minimum.Success) return $"{minimum.Groups[1].Value}+ years";

        var required = Regex.Match(text, @"(?:minimum|at least|required|requires?)\s*(?:of\s*)?(\d{1,2})\s*(?:years?|yrs?)\b", RegexOptions.IgnoreCase);
        return required.Success ? $"{required.Groups[1].Value}+ years" : string.Empty;
    }

    private static bool TryGetExperienceRange(string requiredExperience, out double minimum, out double maximum)
    {
        var range = Regex.Match(requiredExperience, @"^(\d{1,2})-(\d{1,2}) years$");
        if (range.Success)
        {
            minimum = double.Parse(range.Groups[1].Value, CultureInfo.InvariantCulture);
            maximum = double.Parse(range.Groups[2].Value, CultureInfo.InvariantCulture);
            return true;
        }

        var plus = Regex.Match(requiredExperience, @"^(\d{1,2})\+ years$");
        if (plus.Success)
        {
            minimum = double.Parse(plus.Groups[1].Value, CultureInfo.InvariantCulture);
            maximum = 80;
            return true;
        }

        minimum = 0;
        maximum = 0;
        return false;
    }

    private static string StripMarkup(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return string.Empty;
        var decoded = WebUtility.HtmlDecode(value);
        return Regex.Replace(decoded, "<[^>]*>", " ").Replace("**", string.Empty, StringComparison.Ordinal)
            .Replace('\u00a0', ' ').Trim();
    }

    private static bool IsRecruitmentMailbox(string email) =>
        Regex.IsMatch(
            email,
            @"^(?:hr|humanresources|recruit(?:ing|ment)?|talent(?:acquisition|team)?|careers?|jobs?|hiring)(?:[._+-][a-z0-9._+-]+)?@",
            RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    private static string Limit(string? value, int length) =>
        string.IsNullOrWhiteSpace(value) ? string.Empty : value.Trim()[..Math.Min(value.Trim().Length, length)];

    private static string[] DeserializeList(string json) =>
        JsonSerializer.Deserialize<string[]>(json) ?? [];

    private sealed record AdzunaSearchResponse([property: JsonPropertyName("results")] AdzunaJob[]? Results);
    private sealed record AdzunaJob(
        [property: JsonPropertyName("id")] string? Id,
        [property: JsonPropertyName("title")] string? Title,
        [property: JsonPropertyName("description")] string? Description,
        [property: JsonPropertyName("redirect_url")] string? RedirectUrl,
        [property: JsonPropertyName("created")] string? Created,
        [property: JsonPropertyName("contract_time")] string? ContractTime,
        [property: JsonPropertyName("contract_type")] string? ContractType,
        [property: JsonPropertyName("company")] AdzunaCompany? Company,
        [property: JsonPropertyName("location")] AdzunaLocation? Location);
    private sealed record AdzunaCompany([property: JsonPropertyName("display_name")] string? DisplayName);
    private sealed record AdzunaLocation([property: JsonPropertyName("display_name")] string? DisplayName);
    private sealed record HunterDomainSearchResponse([property: JsonPropertyName("data")] HunterDomainSearchData? Data);
    private sealed record HunterDomainSearchData([property: JsonPropertyName("emails")] HunterEmail[]? Emails);
    private sealed record HunterEmail(
        [property: JsonPropertyName("value")] string? Value,
        [property: JsonPropertyName("type")] string? Type,
        [property: JsonPropertyName("sources")] HunterSource[]? Sources);
    private sealed record HunterSource([property: JsonPropertyName("uri")] string? Uri);
}

public sealed record DiscoveredCareerPilotJob(
    string SourceId,
    string Source,
    string Company,
    string Title,
    string Description,
    string Location,
    string Url,
    string EmploymentType,
    string RequiredExperience,
    DateTime? DiscoveredAtUtc,
    double MatchPercentage);

public sealed record JobContactEmail(string Email, string Source, string[] SourceUrls);

public sealed class JobProviderException : Exception
{
    public JobProviderException(string message) : base(message)
    {
    }

    public JobProviderException(string message, Exception innerException) : base(message, innerException)
    {
    }
}
