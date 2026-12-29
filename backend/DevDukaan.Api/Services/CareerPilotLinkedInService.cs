using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using DevDukaan.Api.Models;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.WebUtilities;

namespace DevDukaan.Api.Services;

public sealed class CareerPilotLinkedInService
{
    private const string StateCookieName = "CareerPilot.LinkedIn.State";
    private const string AuthorizationEndpoint = "https://www.linkedin.com/oauth/v2/authorization";
    private const string TokenEndpoint = "https://www.linkedin.com/oauth/v2/accessToken";
    private const string UserInfoEndpoint = "https://api.linkedin.com/v2/userinfo";
    private static readonly TimeSpan StateLifetime = TimeSpan.FromMinutes(10);

    private readonly IConfiguration _configuration;
    private readonly IHttpClientFactory _httpClientFactory;
    private readonly IDataProtector _stateProtector;

    public CareerPilotLinkedInService(
        IConfiguration configuration,
        IHttpClientFactory httpClientFactory,
        IDataProtectionProvider dataProtectionProvider)
    {
        _configuration = configuration;
        _httpClientFactory = httpClientFactory;
        _stateProtector = dataProtectionProvider.CreateProtector("DevDukaan.CareerPilot.LinkedIn.OAuthState.v1");
    }

    public bool IsConfigured =>
        !string.IsNullOrWhiteSpace(_configuration["LinkedIn:ClientId"]) &&
        !string.IsNullOrWhiteSpace(_configuration["LinkedIn:ClientSecret"]) &&
        IsAbsoluteHttpUrl(_configuration["LinkedIn:RedirectUri"]) &&
        IsAbsoluteHttpUrl(_configuration["Frontend:CareerPilotUrl"]);

    public string CreateAuthorizationUrl(Guid userId, HttpContext context)
    {
        EnsureConfigured();

        var state = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));
        var statePayload = JsonSerializer.Serialize(new LinkedInOAuthState(userId, state, DateTimeOffset.UtcNow));
        context.Response.Cookies.Append(StateCookieName, _stateProtector.Protect(statePayload), new CookieOptions
        {
            HttpOnly = true,
            Secure = true,
            SameSite = SameSiteMode.Lax,
            Path = "/api/careerpilot/linkedin/callback",
            MaxAge = StateLifetime
        });

        return QueryHelpers.AddQueryString(AuthorizationEndpoint, new Dictionary<string, string?>
        {
            ["response_type"] = "code",
            ["client_id"] = _configuration["LinkedIn:ClientId"],
            ["redirect_uri"] = _configuration["LinkedIn:RedirectUri"],
            ["scope"] = "openid profile email",
            ["state"] = state
        });
    }

    public void ClearStateCookie(HttpResponse response)
    {
        response.Cookies.Delete(StateCookieName, new CookieOptions
        {
            HttpOnly = true,
            Secure = true,
            SameSite = SameSiteMode.Lax,
            Path = "/api/careerpilot/linkedin/callback"
        });
    }

    public bool TryValidateState(HttpRequest request, out Guid userId)
    {
        userId = Guid.Empty;
        if (!request.Cookies.TryGetValue(StateCookieName, out var protectedPayload) ||
            string.IsNullOrWhiteSpace(protectedPayload) ||
            string.IsNullOrWhiteSpace(request.Query["state"]))
        {
            return false;
        }

        LinkedInOAuthState? state;
        try
        {
            state = JsonSerializer.Deserialize<LinkedInOAuthState>(_stateProtector.Unprotect(protectedPayload));
        }
        catch (Exception exception) when (exception is CryptographicException or JsonException)
        {
            return false;
        }

        if (state is null ||
            state.UserId == Guid.Empty ||
            DateTimeOffset.UtcNow - state.CreatedAtUtc > StateLifetime ||
            state.CreatedAtUtc - DateTimeOffset.UtcNow > TimeSpan.FromMinutes(1))
        {
            return false;
        }

        var expectedState = Encoding.UTF8.GetBytes(state.State);
        var actualState = Encoding.UTF8.GetBytes(request.Query["state"].ToString());
        if (expectedState.Length != actualState.Length ||
            !CryptographicOperations.FixedTimeEquals(expectedState, actualState))
        {
            return false;
        }

        userId = state.UserId;
        return true;
    }

    public async Task<LinkedInMemberProfile> GetAuthorizedMemberProfileAsync(
        string authorizationCode,
        CancellationToken cancellationToken)
    {
        EnsureConfigured();

        try
        {
            using var tokenResponse = await _httpClientFactory.CreateClient("LinkedIn")
                .PostAsync(TokenEndpoint, new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["grant_type"] = "authorization_code",
                    ["code"] = authorizationCode,
                    ["redirect_uri"] = _configuration["LinkedIn:RedirectUri"]!,
                    ["client_id"] = _configuration["LinkedIn:ClientId"]!,
                    ["client_secret"] = _configuration["LinkedIn:ClientSecret"]!
                }), cancellationToken);

            if (!tokenResponse.IsSuccessStatusCode)
            {
                throw new LinkedInIntegrationException("LinkedIn authorization could not be completed.");
            }

            var token = await tokenResponse.Content.ReadFromJsonAsync<LinkedInTokenResponse>(
                cancellationToken: cancellationToken);
            if (string.IsNullOrWhiteSpace(token?.AccessToken))
            {
                throw new LinkedInIntegrationException("LinkedIn did not return an access token.");
            }

            using var userInfoRequest = new HttpRequestMessage(HttpMethod.Get, UserInfoEndpoint);
            userInfoRequest.Headers.Authorization =
                new System.Net.Http.Headers.AuthenticationHeaderValue("Bearer", token.AccessToken);
            using var userInfoResponse = await _httpClientFactory.CreateClient("LinkedIn")
                .SendAsync(userInfoRequest, cancellationToken);

            if (!userInfoResponse.IsSuccessStatusCode)
            {
                throw new LinkedInIntegrationException("LinkedIn profile details could not be retrieved.");
            }

            var member = await userInfoResponse.Content.ReadFromJsonAsync<LinkedInUserInfo>(
                cancellationToken: cancellationToken);
            if (string.IsNullOrWhiteSpace(member?.Subject))
            {
                throw new LinkedInIntegrationException("LinkedIn did not return a member identifier.");
            }

            return new LinkedInMemberProfile(
                member.Subject,
                member.Name?.Trim() ?? string.Empty,
                member.Email?.Trim() ?? string.Empty);
        }
        catch (LinkedInIntegrationException)
        {
            throw;
        }
        catch (Exception exception) when (
            exception is HttpRequestException or TaskCanceledException or JsonException)
        {
            throw new LinkedInIntegrationException(
                "Could not connect to LinkedIn. Please try again later.",
                exception);
        }
    }

    public string BuildWorkspaceRedirect(string result)
    {
        EnsureConfigured();
        return QueryHelpers.AddQueryString(_configuration["Frontend:CareerPilotUrl"]!, "linkedin", result);
    }

    private void EnsureConfigured()
    {
        if (!IsConfigured)
        {
            throw new LinkedInIntegrationException(
                "LinkedIn sign-in is not configured. Add the approved LinkedIn OpenID Connect app settings to the API environment.");
        }
    }

    private static bool IsAbsoluteHttpUrl(string? value)
    {
        return Uri.TryCreate(value, UriKind.Absolute, out var uri) &&
            (uri.Scheme == Uri.UriSchemeHttps ||
             (uri.Scheme == Uri.UriSchemeHttp && uri.IsLoopback));
    }

    private sealed record LinkedInOAuthState(Guid UserId, string State, DateTimeOffset CreatedAtUtc);

    private sealed record LinkedInTokenResponse(
        [property: JsonPropertyName("access_token")] string? AccessToken);

    private sealed record LinkedInUserInfo(
        [property: JsonPropertyName("sub")] string? Subject,
        [property: JsonPropertyName("name")] string? Name,
        [property: JsonPropertyName("email")] string? Email);
}

public sealed record LinkedInMemberProfile(string Subject, string Name, string Email);

public sealed class LinkedInIntegrationException : Exception
{
    public LinkedInIntegrationException(string message) : base(message)
    {
    }

    public LinkedInIntegrationException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}
