package com.bowe.meetstudent.unit.services;

import com.bowe.meetstudent.services.OidcClient;
import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.JWSHeader;
import com.nimbusds.jose.crypto.RSASSASigner;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.gen.RSAKeyGenerator;
import com.nimbusds.jwt.JWTClaimsSet;
import com.nimbusds.jwt.SignedJWT;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;

import java.time.Instant;
import java.util.Date;
import java.util.function.Consumer;

import static org.springframework.test.web.client.match.MockRestRequestMatchers.content;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;
import org.springframework.mock.env.MockEnvironment;
import org.springframework.web.server.ResponseStatusException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class OidcClientTest {
    private final MockEnvironment config = new MockEnvironment()
            .withProperty("app.frontend-base-url", "https://app.example.org")
            .withProperty("app.oidc.google.enabled", "true")
            .withProperty("app.oidc.google.client-id", "client")
            .withProperty("app.oidc.google.client-secret", "private")
            .withProperty("app.oidc.microsoft.enabled", "true")
            .withProperty("app.oidc.microsoft.client-id", "another");

    @Test
    void onlyConfiguredProvidersCanStartAnAuthorization() {
        var client = new OidcClient(config);
        assertThat(client.providers()).containsExactly("google");
        assertThat(client.authorizationUrl("google", "fr", "state", "nonce", "challenge", false))
                .startsWith("https://accounts.google.com/o/oauth2/v2/auth?")
                .contains("code_challenge_method=S256", "code_challenge=challenge", "nonce=nonce",
                        "state=state", "prompt=select_account", "response_type=code")
                .doesNotContain("private");
        assertThatThrownBy(() -> client.authorizationUrl("microsoft", "fr", "state", "nonce", "challenge", false))
                .isInstanceOf(ResponseStatusException.class);
    }

    private static final String TENANT = "9188040d-6c67-4c5b-b112-36a304b66dad";
    private static final String MS = "https://login.microsoftonline.com/";
    private static RSAKey key;

    @BeforeAll
    static void createSigningKey() throws Exception {
        key = new RSAKeyGenerator(2048).keyID("test").generate();
    }

    @Test
    void microsoftAllowsPersonalAndInstitutionalAccountsAndRequestsFreshProof() {
        config.setProperty("app.oidc.microsoft.client-secret", "s");
        var client = new OidcClient(config);
        assertThat(client.providers()).containsExactly("google", "microsoft");
        assertThat(client.authorizationUrl("microsoft", "en", "state", "nonce", "pkce", true))
                .startsWith(MS + "common/oauth2/v2.0/authorize?")
                .contains("max_age=0", "auth_time", "prompt=login", "en%2Fauth%2Fcallback%2Fmicrosoft");
    }

    @Test
    void insecurePublicOriginDisablesLogin() {
        config.setProperty("app.frontend-base-url", "http://app.example.org");
        assertThat(new OidcClient(config).providers()).isEmpty();
    }

    @Test
    void validGoogleIdentityDoesNotRequireAnEmail() throws Exception {
        var client = stub(false, claims -> {}, null, key);
        assertThat(client.exchange("google", "fr", "code", "verifier", "nonce", false, Instant.now().minusSeconds(30)))
                .isEqualTo(new OidcClient.Identity("https://accounts.google.com", "stable", null));
    }

    @ParameterizedTest
    @ValueSource(strings = {"{tenantid}", TENANT})
    void microsoftChecksSigningKeyScopeAndAuthenticationTime(String issuer) throws Exception {
        var client = stub(true, claims -> claims.claim("email", "a@example.org"), MS + issuer + "/v2.0", key);
        assertThat(client.exchange("microsoft", "fr", "code", "verifier", "nonce", true, Instant.now().minusSeconds(30)))
                .isEqualTo(new OidcClient.Identity(MS + TENANT + "/v2.0", "stable", "a@example.org"));
    }

    @Test
    void wrongMicrosoftSigningKeyScopeAndTenantAreRejected() throws Exception {
        reject(stub(true, c -> {}, MS + "different/v2.0", key), "microsoft");
        reject(stub(true, c -> c.claim("tid", "other"), MS + "{tenantid}/v2.0", key), "microsoft");
    }

    @Test
    void googleRequiresFreshAuthenticationForSensitiveActions() throws Exception {
        var client = stub(false, c -> {}, null, key);
        assertThat(client.authorizationUrl("google", "fr", "state", "nonce", "challenge", true))
                .contains("max_age=0", "auth_time", "prompt=select_account");
        assertThat(client.exchange("google", "fr", "code", "verifier", "nonce", true, Instant.now().minusSeconds(30)))
                .isEqualTo(new OidcClient.Identity("https://accounts.google.com", "stable", null));
        reject(stub(false, c -> c.claim("auth_time", Instant.now().minusSeconds(60).getEpochSecond()),
                null, key), "google");
    }

    @Test
    void rejectsIncorrectSignature() throws Exception {
        var wrongKey = new RSAKeyGenerator(2048).keyID("test").generate();
        reject(stub(false, c -> {}, null, wrongKey), "google");
    }

    @Test
    void rejectsUntrustedIssuerAudienceNonceAndDates() throws Exception {
        reject(stub(false, c -> c.issuer("https://other.test"), null, key), "google");
        reject(stub(false, c -> c.audience("other"), null, key), "google");
        reject(stub(false, c -> c.claim("azp", "other"), null, key), "google");
        reject(stub(false, c -> c.claim("nonce", "other"), null, key), "google");
        reject(stub(false, c -> c.expirationTime(Date.from(Instant.now().minusSeconds(3))), null, key), "google");
        reject(stub(false, c -> c.claim("auth_time", null), null, key), "google");
        reject(stub(false, c -> c.claim("auth_time", Instant.now().minusSeconds(600).getEpochSecond()), null, key), "google");
    }

    private void reject(OidcClient client, String provider) {
        assertThatThrownBy(() -> client.exchange(provider, "fr", "code", "verifier", "nonce", true, Instant.now().minusSeconds(30)))
                .isInstanceOf(ResponseStatusException.class).hasMessageContaining("400")
                .hasNoCause();
    }

    private OidcClient stub(boolean microsoft, Consumer<JWTClaimsSet.Builder> edit, String keyIssuer, RSAKey signer)
            throws Exception {
        config.setProperty("app.oidc.microsoft.client-secret", "s");
        var builder = RestClient.builder();
        var server = MockRestServiceServer.bindTo(builder).build();
        var claims = new JWTClaimsSet.Builder().subject("stable")
                .issuer(microsoft ? MS + TENANT + "/v2.0" : "https://accounts.google.com")
                .audience(microsoft ? "another" : "client")
                .claim("nonce", "nonce").claim("tid", TENANT)
                .claim("auth_time", Instant.now().getEpochSecond())
                .issueTime(Date.from(Instant.now().minusSeconds(10)))
                .expirationTime(Date.from(Instant.now().plusSeconds(600)));
        edit.accept(claims);
        var token = new SignedJWT(new JWSHeader.Builder(JWSAlgorithm.RS256).keyID("test").build(), claims.build());
        token.sign(new RSASSASigner(signer));
        var keys = key.toPublicJWK().toJSONObject();
        if (keyIssuer != null) {
            keys.put("issuer", keyIssuer);
        }
        String jwks = new com.fasterxml.jackson.databind.ObjectMapper().writeValueAsString(
                java.util.Map.of("keys", java.util.List.of(keys)));
        server.expect(requestTo(microsoft ? MS + "common/oauth2/v2.0/token" : "https://oauth2.googleapis.com/token"))
                .andExpect(content().string(org.hamcrest.Matchers.containsString("code_verifier=verifier")))
                .andRespond(withSuccess("{\"id_token\":\"" + token.serialize() + "\"}", MediaType.APPLICATION_JSON));
        server.expect(requestTo(microsoft ? MS + "common/discovery/v2.0/keys" : "https://www.googleapis.com/oauth2/v3/certs"))
                .andRespond(withSuccess(jwks, MediaType.APPLICATION_JSON));
        return new OidcClient(config, builder.build());
    }
}
