import { LegalLayout, useLegalLanguage } from './LegalLayout.jsx';

const SUPPORT_EMAIL = String(import.meta.env.VITE_ATOMFOLIO_SUPPORT_EMAIL ?? '').trim();

export function PrivacyPolicy() {
  const [language, setLanguage] = useLegalLanguage();
  const en = language === 'en';

  if (en) {
    return (
      <LegalLayout
        title="Privacy Policy"
        updated="2026-12-10 (Draft)"
        language={language}
        onLanguageChange={setLanguage}
      >
        <h2>1. Information We Collect</h2>
        <ul>
          <li>
            <strong>Account information</strong> — Information needed for sign-in, such as your
            email address (processed by Clerk; passwords are never stored on AtomFolio servers).
          </li>
          <li>
            <strong>Portfolio data</strong> — Holdings you upload via CSV or enter manually
            (tickers, stock names, buy prices, share counts, account labels, and any additional
            columns included in your CSV). Even when using guest mode, this data is sent to and
            stored in our database as well as your browser. AtomFolio does not connect directly to
            your brokerage login.
          </li>
          <li>
            <strong>Guest identifier</strong> — A randomly generated workspace ID stored in your
            browser when you are not signed in. It contains no personal name or contact details and
            is used solely as a key to load your guest workspace.
          </li>
          <li>
            <strong>Usage logs</strong> — Minimal operational request logs (such as rate limiting)
            used to prevent errors and abuse.
          </li>
        </ul>

        <h2>2. How We Use Information</h2>
        <p>
          We use your information only to calculate and visualize your portfolio, sync data across
          devices, and protect the service from abuse. We do not build advertising profiles.
        </p>

        <h2>3. Third-Party Processors &amp; External Lookups</h2>
        <ul>
          <li>
            <strong>Authentication</strong> — Clerk (account authentication)
          </li>
          <li>
            <strong>Database</strong> — Neon (Postgres database hosting)
          </li>
          <li>
            <strong>Hosting</strong> — Vercel (web app and serverless API hosting)
          </li>
          <li>
            <strong>Quotes, news, filings &amp; security info</strong> — Fetched from external
            providers (market quote/news/filing APIs, SEC EDGAR, OpenDART, Wikidata, Yahoo Finance,
            etc.). Only tickers or security names are sent as lookup queries; your account details,
            workspace ID, buy prices, and share quantities are never sent.
          </li>
        </ul>
        <p>We do not sell or share your personal information with third parties beyond the above.</p>

        <h2>4. Data Retention</h2>
        <p>
          Server-stored data for both guest and signed-in workspaces is retained until you delete it
          or request deletion; it does not expire automatically. Deleting a portfolio in the app
          removes that portfolio from the server, though import history metadata (file name, row
          count, validation summary) may remain. Clearing browser storage only removes your local
          copy and guest workspace ID—to delete server copies in guest mode, delete your portfolios
          in the app before clearing browser data.
        </p>

        <h2>5. Your Rights</h2>
        <p>
          You can view, edit, and delete your portfolios directly in the app. Full account and
          server-side data export or deletion requests are handled manually upon request.
          {SUPPORT_EMAIL
            ? ' While signed in, use "Account & Data Deletion" in Settings or contact us below.'
            : ' A dedicated support contact email is being finalized.'}
        </p>

        <h2>6. Cookies &amp; Analytics</h2>
        <p>
          AtomFolio does not use advertising or cross-site tracking cookies. We may use
          privacy-friendly, cookie-free analytics to measure aggregate page views without
          identifying individual visitors. Web fonts are self-hosted and do not send visitor IP
          addresses to external font CDNs.
        </p>

        <h2>7. Security</h2>
        <p>
          Traffic to the deployed service is encrypted via HTTPS, and desktop connection tokens are
          stored only as cryptographic hashes rather than plaintext. However, no online service can
          guarantee absolute security.
        </p>

        <h2>8. Contact</h2>
        <p>
          {SUPPORT_EMAIL ? (
            <>
              For privacy inquiries, contact{' '}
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
      title="개인정보처리방침"
      updated="2026-12-10 (초안)"
      language={language}
      onLanguageChange={setLanguage}
    >
      <h2>1. 수집하는 정보</h2>
      <ul>
        <li>
          <strong>계정 정보</strong> — 로그인 시 이메일 주소 등 인증에 필요한 정보(Clerk를 통해
          처리되며, 비밀번호는 AtomFolio 서버에 저장되지 않습니다).
        </li>
        <li>
          <strong>포트폴리오 데이터</strong> — 업로드한 CSV 또는 직접 입력한 종목명, 티커,
          매수가, 보유수량, 계좌 구분 등. CSV에 들어 있는 다른 열도 함께 저장됩니다. 로그인하지
          않아도 이 데이터는 서버로 전송되어 서버 데이터베이스와 이용 중인 브라우저에
          저장됩니다. 증권사 계정에 직접 연결하지 않습니다.
        </li>
        <li>
          <strong>게스트 식별자</strong> — 로그인하지 않은 경우 브라우저에 생성되는 임의의
          워크스페이스 ID. 이름이나 연락처를 담고 있지 않으며, 서버에 저장된 게스트 데이터를
          불러오는 열쇠로 쓰입니다.
        </li>
        <li>
          <strong>이용 기록</strong> — 오류·남용 방지를 위한 최소한의 요청 로그(레이트 리밋 등).
        </li>
      </ul>

      <h2>2. 수집 목적</h2>
      <p>
        포트폴리오 계산·시각화 기능 제공, 계정 간 데이터 동기화, 서비스 오남용 방지 외의
        목적으로 개인정보를 이용하지 않습니다. 광고 목적의 프로파일링을 하지 않습니다.
      </p>

      <h2>3. 제3자 제공과 위탁</h2>
      <ul>
        <li>
          <strong>인증</strong> — Clerk(계정 인증 처리)
        </li>
        <li>
          <strong>저장소</strong> — Neon(Postgres 데이터베이스 호스팅)
        </li>
        <li>
          <strong>호스팅</strong> — Vercel(웹 서비스와 서버 실행)
        </li>
        <li>
          <strong>시세·뉴스·종목 정보 조회</strong> — 외부 제공자(시세·뉴스·공시 API, Wikidata,
          Yahoo Finance 등)에서 가져옵니다. 이때 보유 종목의 티커나 종목명이 검색어로
          전달됩니다. 계정 정보, 워크스페이스 ID, 매수가, 보유수량은 전달하지 않습니다.
        </li>
      </ul>
      <p>위 항목 외의 제3자에게 개인정보를 판매하거나 제공하지 않습니다.</p>

      <h2>4. 보관 기간</h2>
      <p>
        서버에 저장된 데이터는 게스트와 로그인 계정 모두 이용자가 삭제하거나 삭제를 요청할
        때까지 보관되며, 자동으로 만료되지 않습니다. 앱에서 포트폴리오를 삭제하면 서버의 해당
        포트폴리오도 삭제되지만, 가져오기 이력(파일명, 종목 수, 검사 결과)은 남을 수
        있습니다. 브라우저 데이터를 지우면 브라우저의 사본과 게스트 워크스페이스 ID만
        지워집니다. 서버의 사본은 남고 게스트는 다시 불러올 수 없으므로, 삭제하려면 브라우저
        데이터를 지우기 전에 앱에서 포트폴리오를 삭제하세요.
      </p>

      <h2>5. 이용자의 권리</h2>
      <p>
        이용자는 앱에서 자신의 포트폴리오를 직접 열람, 수정, 삭제할 수 있습니다. 계정과 서버에
        남은 데이터 전체의 열람·삭제는 요청을 접수해 처리하며, 자동 즉시 삭제는 아직 지원하지
        않습니다.
        {SUPPORT_EMAIL
          ? ' 로그인 상태에서 설정 화면의 "계정 및 데이터 삭제" 메뉴를 이용하거나 아래 연락처로 요청해 주세요.'
          : ' 요청을 받을 연락처는 아직 준비 중입니다.'}
      </p>

      <h2>6. 쿠키와 분석 도구</h2>
      <p>
        서비스는 개인을 추적하는 광고성 쿠키를 사용하지 않습니다. 사용성 개선을 위해
        쿠키 없이 동작하는 분석 도구를 사용할 수 있으며, 이 도구는 페이지 조회수 등 집계된
        정보만 수집하고 개인을 식별하지 않습니다. 웹 폰트는 자체 호스팅되어 외부 폰트 CDN으로
        방문자 IP가 전달되지 않습니다.
      </p>

      <h2>7. 보안</h2>
      <p>
        배포된 서비스와의 통신은 HTTPS로 암호화되며, 데스크톱 앱 연결 토큰은 원문이 아닌
        해시만 저장합니다. 다만 어떤 서비스도 완전한 보안을 보장할 수는 없습니다.
      </p>

      <h2>8. 문의</h2>
      <p>
        {SUPPORT_EMAIL ? (
          <>
            개인정보 관련 문의는 <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>로
            연락해 주세요.
          </>
        ) : (
          '문의처가 아직 설정되지 않았습니다.'
        )}
      </p>
    </LegalLayout>
  );
}
