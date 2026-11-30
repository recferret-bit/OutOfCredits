import { ACHIEVEMENT_SPECS, readAchievements } from '../chapters/achievements.js';
import { CHAPTER_MANIFESTS, RIG_PERKS, dossierOf, purchaseOrTogglePerk, readMetagame } from '../chapters/catalog.js';
import { forwardSteamAchievement } from '../chapters/steam-bridge.js';
import { hubBus, refreshOnSaveChange } from './boot.js';
import { el } from './dom.js';
import { captureActiveFocusSelector, restoreActiveFocus } from './focus.js';
import { replaceHubUrl } from './tabs.js';
import { renderWorkshopBinder, type WorkshopBinderTab } from './workshop-binder.js';

/** Workshop landing tab: ~/.bashrc Rig Perks plus Command Grimoire & Malware Dossier binder. */
export function mount(): void {
  const workshopEl = document.getElementById('workshop-rack');
  const binderEl = document.getElementById('binder-content');
  if (!workshopEl || !binderEl) return;

  const scrapPillEl = document.getElementById('scrap-counter-pill');
  const summaryEl = document.getElementById('metagame-summary');
  const tabGrimoireBtn = document.getElementById('tab-grimoire') as HTMLButtonElement | null;
  const tabBestiaryBtn = document.getElementById('tab-bestiary') as HTMLButtonElement | null;
  const chapter = CHAPTER_MANIFESTS.find((c) => c.status === 'playable') ?? CHAPTER_MANIFESTS[0];

  const params = new URLSearchParams(window.location.search);
  let activeTab: WorkshopBinderTab = params.get('tab') === 'bestiary' ? 'bestiary' : 'grimoire';
  let banner = '';

  const syncUrl = (): void => {
    const hash = window.location.hash;
    const want = activeTab === 'bestiary' ? `/workshop.html?tab=bestiary${hash}` : `/workshop.html${hash}`;
    replaceHubUrl(want);
  };

  const render = (): void => {
    const focusSel = captureActiveFocusSelector();
    syncUrl();
    const meta = readMetagame();
    if (scrapPillEl) scrapPillEl.textContent = `${meta.scrap} SILICON SCRAP`;
    const achCount = Object.keys(readAchievements().unlocked).length;
    if (summaryEl) {
      summaryEl.textContent = `${meta.scrap} Silicon Scrap · ${achCount}/${ACHIEVEMENT_SPECS.length} Trophies · ${meta.activePerks.length}/${RIG_PERKS.length} ~/.bashrc Perks Active · ${meta.usedCommands.length} Commands Practiced · ${meta.seenMalware.length}/${dossierOf(chapter).length} Entities Logged`;
    }
    if (tabGrimoireBtn && tabBestiaryBtn) {
      tabGrimoireBtn.className = `comic-btn ${activeTab === 'grimoire' ? 'teal' : 'paper'}`;
      tabBestiaryBtn.className = `comic-btn ${activeTab === 'bestiary' ? 'teal' : 'paper'}`;
      tabGrimoireBtn.setAttribute('aria-pressed', String(activeTab === 'grimoire'));
      tabBestiaryBtn.setAttribute('aria-pressed', String(activeTab === 'bestiary'));
    }

    const flash = banner ? el('div', { class: 'workshop-flash' }, banner) : null;
    const bus = hubBus();
    const cards = RIG_PERKS.map((perk) => {
      const owned = meta.unlockedPerks.includes(perk.id);
      const active = meta.activePerks.includes(perk.id);
      const canBuy = meta.scrap >= perk.costScrap;
      const btnLabel = !owned ? `Install (${perk.costScrap} Scrap)` : active ? 'Active in ~/.bashrc (Disable)' : 'Disabled (Enable)';
      const btn = el(
        'button',
        {
          type: 'button',
          class: `comic-btn ${active ? 'teal' : owned || canBuy ? 'primary' : 'paper'} perk-action-btn`,
          'data-perk-id': perk.id,
        },
        btnLabel,
      );
      btn.addEventListener('click', () => {
        const res = purchaseOrTogglePerk(perk.id);
        for (const ev of res.unlockedAchievements ?? []) {
          void forwardSteamAchievement(ev.steamApiName);
          bus?.emit({ kind: 'kernel', event: ev });
        }
        if (!res.unlockedAchievements?.length) {
          bus?.emit({ kind: 'command', result: res.ok ? 'ok' : 'fail' });
        }
        const achSuffix =
          res.unlockedAchievements && res.unlockedAchievements.length > 0
            ? ` [* Trophy Unlocked: ${res.unlockedAchievements.map((a) => `${a.title} (${a.steamApiName})`).join(', ')}]`
            : '';
        banner = `${res.message}${achSuffix}`;
        render();
      });
      return el(
        'article',
        { class: active ? 'perk-card active' : 'perk-card' },
        el(
          'div',
          {},
          el(
            'div',
            { class: 'level-card-top' },
            el('span', { class: active ? 'door-kicker teal' : 'door-kicker' }, owned ? (active ? 'EQUIPPED' : 'OWNED') : `${perk.costScrap} SCRAP`),
            el('code', { style: 'font-size:11px;' }, perk.bashrcLine),
          ),
          el('h4', { style: 'margin-top:6px;font-family:var(--display);font-size:16px;' }, perk.title),
          el('p', { style: 'font-size:12px;color:#3d3630;margin-top:4px;' }, perk.effectSummary),
        ),
        btn,
      );
    });
    workshopEl.replaceChildren(...(flash ? [flash, ...cards] : cards));
    renderWorkshopBinder(binderEl, activeTab, chapter, meta);
    restoreActiveFocus(focusSel);
  };

  if (tabGrimoireBtn) {
    tabGrimoireBtn.onclick = () => {
      activeTab = 'grimoire';
      render();
    };
  }
  if (tabBestiaryBtn) {
    tabBestiaryBtn.onclick = () => {
      activeTab = 'bestiary';
      render();
    };
  }

  render();
  refreshOnSaveChange(render);
}
