package kr.myworkspace.ledger;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.YearMonth;
import java.util.List;

/**
 * 달마다 현재 잔액에서 아직 처리하지 않은 수입·지출을 더하고 빼는 예상 잔액 가계부. 금액은 원 단위 정수다. done은 이미 현재 잔액에
 * 반영된 항목이라 화면 계산에서 뺀다. wageSource는 월급을 지난달·이번 달 근로장학 계획에서 가져올지, 시급과 시간을 직접 입력할지다.
 */
public record Ledger(@NotNull @Size(max = 120) List<@NotNull @Valid Month> months) {
  static final long MAX_AMOUNT = 1_000_000_000_000L;

  public record Month(
      @NotNull YearMonth month,
      @Min(-MAX_AMOUNT) @Max(MAX_AMOUNT) long balance,
      @NotNull @Pattern(regexp = "previous|current|manual") String wageSource,
      @Min(1) @Max(1_000_000) int hourlyWage,
      double workHours,
      boolean wageReceived,
      @NotNull @Size(max = 50) List<@NotNull @Valid Entry> bills,
      boolean shareReceived,
      @NotNull @Size(max = 50) List<@NotNull @Valid Entry> subscriptions,
      @NotNull @Size(max = 100) List<@NotNull @Valid Item> items) {}

  /** 공동 요금 또는 구독. */
  public record Entry(
      @NotBlank @Size(max = 64) String id,
      @NotNull @Size(max = 40) String name,
      @Min(0) @Max(MAX_AMOUNT) long amount,
      boolean done) {}

  public record Item(
      @NotBlank @Size(max = 64) String id,
      @NotNull @Size(max = 40) String name,
      @NotNull @Pattern(regexp = "income|expense|asset") String kind,
      @Min(0) @Max(MAX_AMOUNT) long amount,
      boolean done) {}
}
