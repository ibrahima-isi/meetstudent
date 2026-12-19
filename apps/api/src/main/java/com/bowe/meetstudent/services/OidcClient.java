package com.bowe.meetstudent.services;

import com.fasterxml.jackson.databind.JsonNode;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jwt.SignedJWT;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.env.Environment;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.stereotype.Service;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.StringUtils;
import org.springframework.web.client.RestClient;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.UriComponentsBuilder;

import java.net.URI;
import java.net.http.HttpClient;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

@Service
public class OidcClient {
    public record Identity(String issuer, String subject, String email) {}

    private record Provider(String name, String authorize, String token, String keys) {}

    private static final String MICROSOFT = "https://login.microsoftonline.com/";
    private static final String COMMON = MICROSOFT + "common/oauth2/v2.0/";
    private static final Pattern TENANT = Pattern.compile(
            "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}");
    private static final List<Provider> PROVIDERS = List.of(
            new Provider("google", "https://accounts.google.com/o/oauth2/v2/auth",
                    "https://oauth2.googleapis.com/token", "https://www.googleapis.com/oauth2/v3/certs"),
            new Provider("microsoft", COMMON + "authorize", COMMON + "token",
                    MICROSOFT + "common/discovery/v2.0/keys"));

    private final Environment config;
    private final RestClient http;
    private final String origin;

    @Autowired
    public OidcClient(Environment config) {
        this(config, createClient());
    }

    public OidcClient(Environment config, RestClient http) {
        this.config = config;
        this.http = http;
        this.origin = frontendOrigin(config.getProperty("app.frontend-base-url", ""));
    }

    private static RestClient createClient() {
        var client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5))
                .followRedirects(HttpClient.Redirect.NEVER).build();
        var factory = new JdkClientHttpRequestFactory(client);
        factory.setReadTimeout(Duration.ofSeconds(10));
        return RestClient.builder().requestFactory(factory).build();
    }

    private static String frontendOrigin(String url) {
        try {
            var uri = URI.create(url);
            if (uri.getHost() == null || uri.getUserInfo() != null || uri.getQuery() != null
                    || uri.getFragment() != null || !List.of("", "/").contains(uri.getPath())) {
                return "";
            }
            boolean local = List.of("localhost", "127.0.0.1", "[::1]").contains(uri.getHost());
            if ("https".equals(uri.getScheme()) || local && "http".equals(uri.getScheme())) {
                return uri.getScheme() + "://" + uri.getRawAuthority();
            }
        } catch (IllegalArgumentException ignored) {
            // A missing or invalid public origin disables external login only.
        }
        return "";
    }

    public List<String> providers() {
        return PROVIDERS.stream().filter(this::enabled).map(Provider::name).toList();
    }

    private String setting(Provider provider, String key) {
        return config.getProperty("app.oidc." + provider.name() + "." + key, "");
    }

    private boolean enabled(Provider provider) {
        return !origin.isEmpty() && Boolean.parseBoolean(setting(provider, "enabled"))
                && StringUtils.hasText(setting(provider, "client-id"))
                && StringUtils.hasText(setting(provider, "client-secret"));
    }

    private Provider requireProvider(String name, String lang) {
        if (!"fr".equals(lang) && !"en".equals(lang)) {
            throw invalid();
        }
        return PROVIDERS.stream().filter(p -> p.name().equals(name) && enabled(p))
                .findFirst().orElseThrow(OidcClient::invalid);
    }

    private String callback(String lang, Provider provider) {
        return origin + "/" + lang + "/auth/callback/" + provider.name();
    }

    public String authorizationUrl(String provider, String lang, String state, String nonce,
                                   String challenge, boolean reauthenticate) {
        var p = requireProvider(provider, lang);
        if (!StringUtils.hasText(state) || !StringUtils.hasText(nonce) || !StringUtils.hasText(challenge)) {
            throw invalid();
        }
        var request = UriComponentsBuilder.fromUriString(p.authorize())
                .queryParam("client_id", "{client}").queryParam("redirect_uri", "{callback}")
                .queryParam("response_type", "code").queryParam("response_mode", "query")
                .queryParam("scope", "openid email profile")
                .queryParam("state", "{state}").queryParam("nonce", "{nonce}")
                .queryParam("code_challenge", "{challenge}").queryParam("code_challenge_method", "S256")
                .queryParam("prompt", reauthenticate && provider.equals("microsoft") ? "login" : "select_account");
        if (reauthenticate) {
            request.queryParam("max_age", 0).queryParam("claims", "{claims}");
        }
        return request.encode().buildAndExpand(Map.of("client", setting(p, "client-id"),
                "callback", callback(lang, p), "state", state, "nonce", nonce, "challenge", challenge,
                "claims", "{\"id_token\":{\"auth_time\":{\"essential\":true}}}")).toUriString();
    }

    public Identity exchange(String provider, String lang, String code, String verifier,
                             String nonce, boolean reauthenticate, Instant issuedAt) {
        var p = requireProvider(provider, lang);
        if (issuedAt == null || !StringUtils.hasText(code) || !StringUtils.hasText(verifier) || !StringUtils.hasText(nonce)) {
            throw invalid();
        }
        var form = new LinkedMultiValueMap<String, String>();
        form.add("grant_type", "authorization_code");
        form.add("code", code);
        form.add("code_verifier", verifier);
        form.add("redirect_uri", callback(lang, p));
        form.add("client_id", setting(p, "client-id"));
        form.add("client_secret", setting(p, "client-secret"));
        try {
            var response = http.post().uri(p.token()).contentType(MediaType.APPLICATION_FORM_URLENCODED)
                    .body(form).retrieve().body(JsonNode.class);
            if (response == null || response.has("error") || !response.path("id_token").isTextual()) {
                throw invalid();
            }
            return verify(p, response.get("id_token").textValue(), nonce, reauthenticate ? issuedAt : null);
        } catch (Exception ignored) {
            // Provider errors and parser messages may contain credentials or identity data.
            throw invalid();
        }
    }

    private Identity verify(Provider provider, String token, String nonce, Instant reauthenticateSince)
            throws java.text.ParseException, com.nimbusds.jose.JOSEException {
        var header = SignedJWT.parse(token).getHeader();
        if (!StringUtils.hasText(header.getKeyID()) || !"RS256".equals(header.getAlgorithm().getName())) {
            throw invalid();
        }
        var document = http.get().uri(provider.keys()).retrieve().body(JsonNode.class);
        if (document == null || !document.path("keys").isArray()) {
            throw invalid();
        }
        for (var key : document.get("keys")) {
            if (header.getKeyID().equals(key.path("kid").textValue())
                    && "sig".equals(key.path("use").asText("sig"))
                    && "RS256".equals(key.path("alg").asText("RS256"))) {
                var publicKey = RSAKey.parse(key.toString()).toRSAPublicKey();
                var jwt = NimbusJwtDecoder.withPublicKey(publicKey).build().decode(token);
                validateClaims(jwt, setting(provider, "client-id"), nonce, reauthenticateSince);
                String issuer = validateIssuer(provider, jwt, key);
                return new Identity(issuer, jwt.getSubject(), jwt.getClaimAsString("email"));
            }
        }
        throw invalid();
    }

    private static String validateIssuer(Provider provider, Jwt jwt, JsonNode key) {
        String issuer = jwt.getClaimAsString("iss");
        if ("google".equals(provider.name())) {
            if (!"https://accounts.google.com".equals(issuer) && !"accounts.google.com".equals(issuer)) {
                throw invalid();
            }
            return "https://accounts.google.com";
        }
        String tenant = jwt.getClaimAsString("tid");
        if (tenant == null || !TENANT.matcher(tenant).matches()
                || !(MICROSOFT + tenant + "/v2.0").equals(issuer)
                || !issuer.equals(key.path("issuer").asText("").replace("{tenantid}", tenant))) {
            throw invalid();
        }
        return issuer;
    }

    private static void validateClaims(Jwt jwt, String client, String nonce, Instant reauthenticateSince) {
        var now = Instant.now();
        if (!StringUtils.hasText(jwt.getSubject()) || !nonce.equals(jwt.getClaim("nonce"))
                || !List.of(client).equals(jwt.getAudience())
                || jwt.hasClaim("azp") && !client.equals(jwt.getClaim("azp"))
                || jwt.getExpiresAt() == null || !jwt.getExpiresAt().isAfter(now)
                || jwt.getIssuedAt() == null || jwt.getIssuedAt().isAfter(now.plusSeconds(60))) {
            throw invalid();
        }
        if (reauthenticateSince != null) {
            var time = jwt.getClaimAsInstant("auth_time");
            // OIDC auth_time is a whole Unix second. Never accept an earlier SSO session.
            if (time == null || time.getEpochSecond() < reauthenticateSince.getEpochSecond()
                    || time.isBefore(now.minusSeconds(300)) || time.isAfter(now.plusSeconds(60))) {
                throw invalid();
            }
        }
    }

    private static ResponseStatusException invalid() {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid external sign-in");
    }
}
