package kr.myworkspace.ledger;

import java.io.IOException;
import java.math.BigDecimal;
import java.math.MathContext;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.concurrent.TimeUnit;
import kr.myworkspace.common.error.ApiException;
import org.springframework.stereotype.Service;
import tools.jackson.databind.json.JsonMapper;

/** 외화 구독을 원화로 바꾸는 환율. 1분 동안 재사용하고, 조회에 실패하면 마지막으로 받은 환율을 쓴다. */
@Service
public class ExchangeRateService {
  static final List<String> CURRENCIES = List.of("JPY", "USD", "INR", "ARS");

  /** rates는 외화 1단위의 원화 금액이다. */
  public record ExchangeRates(Instant updatedAt, Map<String, BigDecimal> rates) {}

  final JsonMapper json;
  final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
  private ExchangeRates last;
  private Instant nextFetch = Instant.MIN;

  ExchangeRateService(JsonMapper json) {
    this.json = json;
  }

  public synchronized ExchangeRates get() {
    if (!now().isBefore(nextFetch)) {
      try {
        last = new ExchangeRates(now(), parse(download()));
      } catch (Exception e) {
        if (e instanceof InterruptedException) Thread.currentThread().interrupt();
        org.slf4j.LoggerFactory.getLogger(getClass())
            .warn("환율 갱신 실패: {}", e.getClass().getSimpleName());
      }
      nextFetch = now().plusSeconds(last == null ? 5 : 60);
    }
    if (last == null) throw new ApiException(503, "NETWORK", "환율을 불러오지 못했습니다.");
    return last;
  }

  Instant now() {
    return Instant.now();
  }

  String download() throws Exception {
    return fetch(
        URI.create("https://api.coinbase.com/v2/exchange-rates?currency=KRW"),
        Duration.ofSeconds(5));
  }

  /** HttpRequest.timeout은 응답 헤더까지만 적용되므로 본문까지 포함해 기다리는 시간을 제한한다. */
  String fetch(URI uri, Duration limit) throws Exception {
    var pending =
        http.sendAsync(
            HttpRequest.newBuilder(uri).GET().build(), HttpResponse.BodyHandlers.ofString());
    try {
      var response = pending.get(limit.toMillis(), TimeUnit.MILLISECONDS);
      if (response.statusCode() != 200) throw new IOException("HTTP " + response.statusCode());
      return response.body();
    } finally {
      pending.cancel(true);
    }
  }

  /** 응답은 1원의 외화 금액이라 뒤집는다. 통화가 하나라도 없거나 0 이하면 실패로 본다. */
  Map<String, BigDecimal> parse(String body) {
    var perWon = json.readTree(body).path("data").path("rates");
    Map<String, BigDecimal> rates = new TreeMap<>();
    for (String currency : CURRENCIES) {
      var value = new BigDecimal(perWon.path(currency).asString());
      if (value.signum() <= 0) throw new IllegalArgumentException("Invalid rate");
      rates.put(currency, BigDecimal.ONE.divide(value, new MathContext(10)));
    }
    return rates;
  }
}
