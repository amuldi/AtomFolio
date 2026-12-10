import { LegalLayout, useLegalLanguage } from './LegalLayout.jsx';

const SUPPORT_EMAIL = String(import.meta.env.VITE_ATOMFOLIO_SUPPORT_EMAIL ?? '').trim();

export function TermsOfService() {
  const [language, setLanguage] = useLegalLanguage();
  const en = language === 'en';

  if (en) {
    return (
      <LegalLayout
        title="Terms of Service"
        updated="2026-12-10 (Draft)"
        language={language}
        onLanguageChange={setLanguage}
      >
        <h2>1. About the Service</h2>
        <p>
          AtomFolio (&quot;Service&quot;) is a personal portfolio dashboard that calculates and
          visualizes investment holdings (symbols, buy prices, quantities, etc.) uploaded via CSV or
          entered manually. You can use the Service in guest mode without signing in, or sign in to
          link your workspaces to an account.
        </p>

        <h2>2. Not Investment Advice</h2>
        <p>
          All returns, allocations, portfolio scores, guru comparisons, and simulation outputs shown
          by the Service are <strong>mechanical calculations based on data you provide</strong> and
          public filings. AtomFolio is not a registered investment adviser, and nothing in the
          Service constitutes investment advice or a recommendation to buy or sell any security. You
          are solely responsible for your own investment decisions and outcomes.
        </p>

        <h2>3. Market Data Limitations</h2>
        <p>
          Live quotes, financials, filings, and news are sourced from external providers and may be
          delayed, incomplete, or temporarily unavailable. If upstream providers fail, the Service
          may display the most recent cached response. Always verify figures on your brokerage
          platform before making trading decisions.
        </p>

        <h2>4. User Responsibilities</h2>
        <ul>
          <li>Do not upload data belonging to others in a way that harms or misleads anyone.</li>
          <li>Do not share your guest workspace ID or account credentials with others.</li>
          <li>
            Do not disrupt normal operation of the Service (such as excessive automated requests).
          </li>
        </ul>

        <h2>5. Data Storage &amp; Deletion</h2>
        <p>
          Portfolio data is stored in both your browser and our database even in guest mode. You can
          delete portfolios directly inside the app.
          {SUPPORT_EMAIL
            ? ' To request full account and data deletion, use "Account & Data Deletion" in Settings.'
            : ''}
          {' '}See our <a href="/privacy">Privacy Policy</a> for details.
        </p>

        <h2>6. Limitation of Liability</h2>
        <p>
          The Service is provided &quot;as is&quot; without warranties of uninterrupted availability
          or calculation accuracy. To the maximum extent permitted by law, liability for damages
          arising from use or inability to use the Service is limited.
        </p>

        <h2>7. Changes to These Terms</h2>
        <p>
          We may update these Terms as the Service evolves and will update the &quot;Effective&quot;
          date on this page. Material changes will be announced within the Service.
        </p>

        <h2>8. Contact</h2>
        <p>
          {SUPPORT_EMAIL ? (
            <>
              Questions about these Terms can be sent to{' '}
              <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
            </>
          ) : (
            'A support contact address has not been configured yet.'
          )}
        </p>
      </LegalLayout>
    );
  }

  return (
    <LegalLayout
      title="이용약관"
      updated="2026-12-10 (초안)"
      language={language}
      onLanguageChange={setLanguage}
    >
      <h2>1. 서비스 소개</h2>
      <p>
        AtomFolio(이하 &quot;서비스&quot;)는 이용자가 업로드하거나 직접 입력한 투자 데이터(보유
        종목, 매수가, 수량 등)를 계산·시각화해서 보여주는 개인용 포트폴리오 대시보드입니다.
        서비스는 로그인 없이 게스트로도 이용할 수 있으며, 로그인 시 데이터가 계정에 연결됩니다.
      </p>

      <h2>2. 투자 자문이 아닙니다</h2>
      <p>
        서비스가 표시하는 수익률, 자산 배분, 포트폴리오 점수, 투자 시뮬레이션 결과는 모두
        <strong>이용자가 입력하거나 업로드한 데이터를 기계적으로 계산한 결과</strong>이며,
        특정 종목의 매수·매도를 권유하거나 추천하지 않습니다. AtomFolio는 투자자문업으로
        등록된 서비스가 아니며, 서비스에서 제공하는 어떤 정보도 투자 자문·매매 추천으로
        해석되어서는 안 됩니다. 투자 판단과 그 결과에 대한 책임은 전적으로 이용자 본인에게
        있습니다.
      </p>

      <h2>3. 시세 데이터의 한계</h2>
      <p>
        실시간 시세·뉴스는 여러 외부 제공자(증권사 오픈API, 포털, 해외 데이터 제공자 등)로부터
        가져오며, 지연되거나 일시적으로 최신이 아닐 수 있습니다. 여러 제공자가 동시에 실패하면
        서비스는 마지막으로 성공한 응답을 표시할 수 있습니다. 실제 매매 판단에는 반드시
        증권사의 정식 거래 화면을 확인하시기 바랍니다.
      </p>

      <h2>4. 이용자의 의무</h2>
      <ul>
        <li>본인의 실제 투자 데이터가 아닌 정보를 업로드해 타인에게 피해를 주지 않습니다.</li>
        <li>게스트 워크스페이스 ID, 계정 정보를 타인과 공유하지 않습니다.</li>
        <li>서비스의 정상적인 운영을 방해하는 방식(과도한 자동 요청 등)으로 이용하지 않습니다.</li>
      </ul>

      <h2>5. 데이터 저장과 삭제</h2>
      <p>
        포트폴리오 데이터는 게스트로 이용하는 경우에도 브라우저와 서버에 저장됩니다.
        포트폴리오는 앱에서 직접 삭제할 수 있습니다.
        {SUPPORT_EMAIL
          ? ' 계정 및 데이터 전체 삭제는 설정 화면의 "계정 및 데이터 삭제" 메뉴에서 요청할 수 있습니다.'
          : ''}
        자세한 내용은 <a href="/privacy">개인정보처리방침</a>을 참고하세요.
      </p>

      <h2>6. 책임 제한</h2>
      <p>
        서비스는 &quot;있는 그대로&quot; 제공되며, 계산 결과의 정확성이나 서비스의 무중단 운영을
        보장하지 않습니다. 서비스 이용 또는 이용 불가로 발생한 손해에 대해 법이 허용하는
        범위에서 책임을 제한합니다.
      </p>

      <h2>7. 약관의 변경</h2>
      <p>
        서비스 개선에 따라 이 약관은 변경될 수 있으며, 변경 시 이 페이지의 &quot;시행일&quot;을
        갱신합니다. 중대한 변경은 서비스 내에서 별도로 고지합니다.
      </p>

      <h2>8. 문의</h2>
      <p>
        {SUPPORT_EMAIL ? (
          <>
            이 약관에 대한 문의는 <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>로
            연락해 주세요.
          </>
        ) : (
          '문의처가 아직 설정되지 않았습니다.'
        )}
      </p>
    </LegalLayout>
  );
}
