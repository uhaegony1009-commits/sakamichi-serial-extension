// 도구 모음 아이콘을 누르면 옆 패널이 열린다
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

// 사쿠라자카 응모 목록은 Referer 가 없으면 "페이지 선택" 안내 화면만 준다
// → 확장이 목록을 받아올 때만 Referer 를 그 주소로 붙인다
const GROUPS = ["nogizaka46", "sakurazaka46", "hinatazaka46"];

async function setRules() {
  const rules = GROUPS.map((slug, i) => ({
    id: i + 1,
    priority: 1,
    action: {
      type: "modifyHeaders",
      requestHeaders: [{ header: "referer", operation: "set", value: `https://ticket.fortunemeets.app/${slug}` }],
    },
    condition: {
      regexFilter: `^https://ticket\\.fortunemeets\\.app/${slug}/?$`,
      resourceTypes: ["xmlhttprequest"],
    },
  }));
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: rules.map((r) => r.id),
    addRules: rules,
  });
}

chrome.runtime.onInstalled.addListener(setRules);
chrome.runtime.onStartup.addListener(setRules);
