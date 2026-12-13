import { useCallback, useEffect, useMemo, useState } from "react";
import MapEngine from "./ported-map/MapEngine.js";
import { createV3SupabaseClient } from "./supabase/client.js";
import { UberAuthPanel } from "./supabase/AuthPanel.js";
import { ChangelogModal } from "./dashboard/ChangelogModal.js";
import { OfferMapModal } from "./offer/OfferMapModal.js";
import { DUMMY_OFFERS } from "./offer/dummy-offers.js";
import { useLiveOffers } from "./offer/live-offers.js";
import { UberRepository } from "./uber/repository.js";
import { UberWeekService } from "./uber/service.js";
import { deriveEarningsTransition, type EarningsTransition } from "./uber/milestones.js";
import type { UberDashboard, WeeklySummary, WorkWeight } from "./uber/types.js";

const SUPABASE_URL = "https://doaokmhdfwdwtkwxxksx.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_r_oYKrDrzU-BGgNIerSu9w_DSLnSTLJ";

export default function App() {
  const supabaseClient = useMemo(() => createV3SupabaseClient(SUPABASE_URL, SUPABASE_ANON_KEY), []);
  const service = useMemo(() => new UberWeekService(new UberRepository(supabaseClient)), [supabaseClient]);
  
  const [session, setSession] = useState<boolean | null>(null);
  const [dashboard, setDashboard] = useState<UberDashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [transition, setTransition] = useState<EarningsTransition | null>(null);
  const [viewDate, setViewDate] = useState<string | null>(null);

  useEffect(() => {
    supabaseClient.auth.getSession().then(({ data }) => setSession(!!data.session));
    const { data: { subscription } } = supabaseClient.auth.onAuthStateChange((_event, newSession) => {
      setSession(!!newSession);
      if (!newSession) setDashboard(null);
    });
    return () => subscription.unsubscribe();
  }, [supabaseClient]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    setError(null);
    void service.initializeCurrentWeek()
      .then(() => service.getDashboard((viewDate as any) ?? undefined))
      .then((value) => {
        if (active) {
          setDashboard(value);
          if (!value) setError("Current week plan could not be loaded");
        }
      })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : "Unable to load Uber data");
      });
    return () => { active = false; };
  }, [service, viewDate, session]);

  const saveEarnings = useCallback(async (previewPence: number) => {
    const refreshed = await service.saveTodayEarnings(previewPence, dashboard?.today);
    if (!refreshed) throw new Error("No current week plan exists");
    if (dashboard) setTransition(deriveEarningsTransition(dashboard, refreshed, Date.now()));
    setDashboard(refreshed);
    return refreshed;
  }, [service, dashboard]);

  const saveMileage = useCallback(async (milesTenths: number) => {
    const refreshed = await service.saveTodayMileage(milesTenths, dashboard?.today);
    if (!refreshed) throw new Error("No current week plan exists");
    setDashboard(refreshed);
    return refreshed;
  }, [service, dashboard]);

  const savePlan = useCallback(async (amTargets: number[], pmTargets: number[]) => {
    const refreshed = await service.saveAmPmPlan(amTargets, pmTargets, dashboard?.today);
    if (!refreshed) throw new Error("No current week plan exists");
    setDashboard(refreshed);
    return refreshed;
  }, [service, dashboard]);

  const loadHistory = useCallback(async (): Promise<WeeklySummary[]> => {
    return service.getWeeklyHistory(dashboard?.today);
  }, [service, dashboard]);

  
  
  const updateShift = useCallback(async (shiftId: string, updates: { startTimestamp?: string, endTimestamp?: string, startEarningsPence?: number, endEarningsPence?: number }) => {
    const refreshed = await service.updateShift(shiftId, updates, dashboard?.today);
    if (!refreshed) throw new Error("No current week plan exists");
    setDashboard(refreshed);
    return refreshed;
  }, [service, dashboard]);

  const deleteShift = useCallback(async (shiftId: string) => {
    const refreshed = await service.deleteShift(shiftId, dashboard?.today);
    if (!refreshed) throw new Error("No current week plan exists");
    setDashboard(refreshed);
    return refreshed;
  }, [service, dashboard]);

  const startShift = useCallback(async (shiftType: 'am' | 'pm', startEarnings: number) => {
    const refreshed = await service.startShift(shiftType, dashboard?.today, startEarnings);
    if (!refreshed) throw new Error("No current week plan exists");
    setDashboard(refreshed);
    return refreshed;
  }, [service, dashboard]);

  const endShift = useCallback(async (shiftId: string, endEarnings: number) => {
    const refreshed = await service.endShift(shiftId, dashboard?.today, endEarnings);
    if (!refreshed) throw new Error("No current week plan exists");
    setDashboard(refreshed);
    return refreshed;
  }, [service, dashboard]);


  const [showChangelog, setShowChangelog] = useState(false);

  useEffect(() => {
    (window as any).showChangelog = () => setShowChangelog(true);
  }, []);

  // Offer modal preview with dummy data: open with ?offer=demo or window.showOfferPreview().
  const [offerIndex, setOfferIndex] = useState<number | null>(() => new URLSearchParams(window.location.search).get("offer") === "demo" ? 0 : null);
  const closeOffer = useCallback(() => setOfferIndex(null), []);

  useEffect(() => {
    (window as any).showOfferPreview = () => setOfferIndex(0);
  }, []);

  // Live offers sent by the UberIntel phone pop up automatically while signed in.
  const liveOffer = useLiveOffers(supabaseClient, session === true);

  return (
    <>
      <MapEngine
        dashboard={dashboard}
        preview={false}
        onSaveTodayEarnings={saveEarnings}
        onSaveMileage={saveMileage}
        onSavePlan={savePlan}
        onLoadHistory={loadHistory}
        onChangeDate={setViewDate}
        onSignOut={async () => { await supabaseClient.auth.signOut(); }}
        onStartShift={startShift} onEndShift={endShift} onUpdateShift={updateShift} onDeleteShift={deleteShift}
        transition={transition}
      />
      {session === false && <UberAuthPanel client={supabaseClient} />}
      {!dashboard && error && session && (
        <div className="uber-load-error" role="status" style={{ display: "flex", gap: "12px", alignItems: "center" }}>
          <span>Uber data unavailable: {error}</span>
          <button type="button" onClick={() => supabaseClient?.auth.signOut()} style={{ padding: "6px 12px", background: "#ff6379", color: "#fff", border: "none", borderRadius: "6px", cursor: "pointer", fontWeight: "bold" }}>Sign Out</button>
        </div>
      )}
      {showChangelog && (
        <div className="uber-modal-backdrop" role="presentation" onMouseDown={() => setShowChangelog(false)}>
          <section className="uber-modal" role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
            <ChangelogModal onClose={() => setShowChangelog(false)} />
          </section>
        </div>
      )}
      {liveOffer.offer && (
        <div className="uber-modal-backdrop" role="presentation" onMouseDown={liveOffer.dismiss}>
          <section className="uber-modal offer-modal-shell" role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
            <OfferMapModal key={liveOffer.offer.id} offer={liveOffer.offer} live onClose={liveOffer.dismiss} />
          </section>
        </div>
      )}
      {!liveOffer.offer && offerIndex !== null && DUMMY_OFFERS[offerIndex] && (
        <div className="uber-modal-backdrop" role="presentation" onMouseDown={closeOffer}>
          <section className="uber-modal offer-modal-shell" role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
            <OfferMapModal
              offer={DUMMY_OFFERS[offerIndex]}
              onClose={closeOffer}
              onNext={() => setOfferIndex((index) => ((index ?? 0) + 1) % DUMMY_OFFERS.length)}
            />
          </section>
        </div>
      )}
    </>
  );
}
