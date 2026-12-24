package kr.myworkspace.ledger;

import static org.assertj.core.api.Assertions.*;
import static org.junit.jupiter.api.Assertions.assertTimeoutPreemptively;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.URI;
import java.time.Duration;
import java.time.Instant;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import kr.myworkspace.common.error.ApiException;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class ExchangeRateServiceTest {
  static final String BODY =
      "{\"data\":{\"currency\":\"KRW\",\"rates\":{\"JPY\":\"0.125\",\"USD\":\"0.0008\",\"INR\":\"0.0625\",\"ARS\":\"1.25\"}}}";

  static class Fake extends ExchangeRateService {
    Instant now = Instant.parse("2026-12-24T00:00:00Z");
    String body = BODY;
    int calls;

    Fake() {
      super(JsonMapper.builder().build());
    }

    @Override
    Instant now() {
      return now;
    }

    @Override
    String download() throws IOException {
      calls++;
      if (body == null) throw new IOException("offline");
      return body;
    }
  }

  @Test
  void convertsToWonPerUnitAndReusesRatesForOneMinute() {
    var service = new Fake();
    var first = service.get();
    assertThat(first.rates().get("USD")).isEqualByComparingTo("1250");
    assertThat(first.rates().get("JPY")).isEqualByComparingTo("8");
    assertThat(first.rates().get("INR")).isEqualByComparingTo("16");
    assertThat(first.rates().get("ARS")).isEqualByComparingTo("0.8");
    service.now = service.now.plusSeconds(59);
    assertThat(service.get()).isSameAs(first);
    assertThat(service.calls).isEqualTo(1);
    service.now = service.now.plusSeconds(1);
    assertThat(service.get().updatedAt()).isAfter(first.updatedAt());
  }

  @Test
  void keepsLastRatesWhenRefreshFailsAndReportsFailureWithoutAny() {
    var service = new Fake();
    service.body = null;
    assertThatThrownBy(service::get).isInstanceOf(ApiException.class);
    service.body = BODY;
    service.now = service.now.plusSeconds(5);
    var good = service.get();
    service.body = BODY.replace("\"0.0008\"", "\"0\"");
    service.now = service.now.plusSeconds(60);
    assertThat(service.get()).isSameAs(good);
    service.body = BODY.replace("\"INR\"", "\"XXX\"");
    service.now = service.now.plusSeconds(60);
    assertThat(service.get()).isSameAs(good);
  }

  @Test
  void stopsWaitingWhenResponseBodyStalls() throws Exception {
    try (var server = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
      var stalled =
          CompletableFuture.supplyAsync(
              () -> {
                try {
                  var socket = server.accept();
                  socket.getInputStream().read(new byte[4096]);
                  socket
                      .getOutputStream()
                      .write("HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\n{".getBytes());
                  return socket;
                } catch (IOException e) {
                  throw new UncheckedIOException(e);
                }
              });
      var uri = URI.create("http://127.0.0.1:" + server.getLocalPort());
      assertTimeoutPreemptively(
          Duration.ofSeconds(5),
          () ->
              assertThatThrownBy(() -> new Fake().fetch(uri, Duration.ofMillis(500)))
                  .isInstanceOf(TimeoutException.class));
      stalled.get(1, TimeUnit.SECONDS).close();
    }
  }
}
