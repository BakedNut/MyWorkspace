package kr.myworkspace.ledger;

import jakarta.validation.Valid;
import jakarta.validation.constraints.DecimalMax;
import jakarta.validation.constraints.DecimalMin;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.math.BigDecimal;
import java.time.YearMonth;
import java.util.List;

/**
 * 달마다 현재 잔액에서 아직 처리하지 않은 수입·지출을 더하고 빼는 예상 잔액 가계부. 금액은 원 단위 정수다. done은 이미 현재 잔액에
 * 반영된 항목이라 화면 계산에서 뺀다. wageSource는 월급을 지난달·이번 달 근로장학 계획에서 가져올지, 시급과 시간을 직접 입력할지다.
 * defaultAllowance·defaultRent는 새 달에 넣는 용돈과 월세, rowOrder는 계산 표에서 옮긴 행의 순서다. livingBudget은 그 달 식비+생활비이고, spendings는 거기서 이미 쓴 돈이다. 이 필드들이 생기기 전 문서도 읽도록 새 필드는 null을 허용하는 타입으로 둔다.
 */
public record Ledger(
    @NotNull @Min(0) @Max(Ledger.MAX_AMOUNT) Long defaultAllowance,
    @NotNull @Min(0) @Max(Ledger.MAX_AMOUNT) Long defaultRent,
    @NotNull @Size(max = 120) List<@NotNull @Valid Month> months) {
  static final long MAX_AMOUNT = 1_000_000_000_000L;

  public record Month(
      @NotNull YearMonth month,
      @Min(-MAX_AMOUNT) @Max(MAX_AMOUNT) long balance,
      @NotNull @Pattern(regexp = "previous|current|manual") String wageSource,
      @Min(1) @Max(1_000_000) int hourlyWage,
      double workHours,
      boolean wageReceived,
      @NotNull @Min(0) @Max(MAX_AMOUNT) Long allowance,
      @NotNull Boolean allowanceReceived,
      @NotNull @Size(max = 50) List<@NotNull @Valid Entry> bills,
      @NotNull @Size(max = 50) List<@NotNull @Valid Subscription> subscriptions,
      @NotNull @Size(max = 100) List<@NotNull @Valid Item> items,
      @NotNull @Size(max = 105) List<@NotBlank @Size(max = 64) String> rowOrder,
      @NotNull @Min(0) @Max(MAX_AMOUNT) Long livingBudget,
      @NotNull Boolean livingDone,
      @NotNull @Size(max = 200) List<@NotNull @Valid Spending> spendings) {}

  /** 월세·공과금 요금. */
  public record Entry(
      @NotBlank @Size(max = 64) String id,
      @NotNull @Size(max = 40) String name,
      @Min(0) @Max(MAX_AMOUNT) long amount,
      boolean done) {}

  /** 식비+생활비에서 쓴 돈. name은 지출한 곳이다. */
  public record Spending(
      @NotBlank @Size(max = 64) String id,
      @NotNull @Size(max = 40) String name,
      @Min(0) @Max(MAX_AMOUNT) long amount) {}

  /** 금액은 통화 단위다. 원·엔은 정수, 나머지는 소수 둘째 자리까지 쓴다. */
  public record Subscription(
      @NotBlank @Size(max = 64) String id,
      @NotNull @Size(max = 40) String name,
      @NotNull @Pattern(regexp = "KRW|JPY|USD|INR|ARS") String currency,
      @NotNull
          @DecimalMin("0")
          @DecimalMax("1000000000000")
          @Digits(integer = 13, fraction = 2)
          BigDecimal amount,
      boolean done) {}

  public record Item(
      @NotBlank @Size(max = 64) String id,
      @NotNull @Size(max = 40) String name,
      @NotNull @Pattern(regexp = "income|expense|asset") String kind,
      @Min(0) @Max(MAX_AMOUNT) long amount,
      boolean done) {}
}
