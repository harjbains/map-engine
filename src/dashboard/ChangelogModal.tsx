import "./uber-panels.css";

export function ChangelogModal({ onClose }: { onClose: () => void }) {
  return (
    <section className="uber-panel" aria-label="Changelog">
      <header>
        <div>
          <small>MAP-ENGINE</small>
          <h1>v3.11.0 Updates</h1>
          <p>Today's total and £ per hour on every ride, bigger stop warnings</p>
        </div>
        <button type="button" aria-label="Close changelog" onClick={onClose}>×</button>
      </header>
      <div style={{ padding: "10px 0", display: "grid", gap: "10px", color: "#d9f5ff", lineHeight: 1.4 }}>
        <article style={{ background: "rgba(0,0,0,0.2)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#35f1bd", fontSize: "16px" }}>If accepted, and bigger warnings</h3>
          <p style={{ margin: 0, fontSize: "14px", opacity: 0.9 }}>Each ride shows what today's total and pounds per hour would be if you accept it (trial: turn off in Settings → Live offers). Reservation and multiple stop warnings are larger and keep flashing, and stay on the map after you accept until you tap them.</p>
        </article>
        <article style={{ background: "rgba(0,0,0,0.2)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#35f1bd", fontSize: "16px" }}>Per mile, dashboard and street names</h3>
          <p style={{ margin: 0, fontSize: "14px", opacity: 0.9 }}>Ride details is 25% bigger and shows pounds per mile for the whole trip: green at or above your threshold, dark red below it (Settings → Live offers). Saving earnings or miles returns to the dashboard. Street names no longer creep along the road. Miles read without their decimal point (17 instead of 1.7) are corrected and marked ≈.</p>
        </article>
        <article style={{ background: "rgba(0,0,0,0.2)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#35f1bd", fontSize: "16px" }}>Home-screen icon</h3>
          <p style={{ margin: 0, fontSize: "14px", opacity: 0.9 }}>Saved to a home screen, Map Engine now shows its arrow icon instead of a plain "M". Beta has its own icon with an amber BETA label and is named "Map Beta".</p>
        </article>
        <article style={{ background: "rgba(0,0,0,0.2)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#35f1bd", fontSize: "16px" }}>Offer timings</h3>
          <p style={{ margin: 0, fontSize: "14px", opacity: 0.9 }}>Each live offer now records how long it took to reach this screen, show the pins and draw the route, so the slowest step can be made faster. Nothing on screen changes.</p>
        </article>
        <article style={{ background: "rgba(0,0,0,0.2)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#35f1bd", fontSize: "16px" }}>Navigation starts when you accept (Beta)</h3>
          <p style={{ margin: 0, fontSize: "14px", opacity: 0.9 }}>When the phone sees you accept a ride, the route to A starts by itself (with a Cancel button for a few seconds). A ride accepted during a trip waits as "Next" and starts when you reach the current drop-off; tap the Next chip to start it early.</p>
        </article>
        <article style={{ background: "rgba(0,0,0,0.2)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#35f1bd", fontSize: "16px" }}>On to B (Beta)</h3>
          <p style={{ margin: 0, fontSize: "14px", opacity: 0.9 }}>After Navigate to A, the route switches to the drop-off (B) by itself once you are within 100 m of A. You can also tap the A pin to switch to B straight away.</p>
        </article>
        <article style={{ background: "rgba(0,0,0,0.2)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#35f1bd", fontSize: "16px" }}>Current and Beta</h3>
          <p style={{ margin: 0, fontSize: "14px", opacity: 0.9 }}>Settings → App now switches between Current (the everyday version) and Beta (new features first). Beta's badge is amber. First Beta feature: Avoid lanes on every ride — an amber route that keeps off narrow lanes, its time and distance for Pickup, Destination and Trip, and a Navigate to A button that starts the lane-free route to the pickup.</p>
        </article>
        <article style={{ background: "rgba(0,0,0,0.2)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#35f1bd", fontSize: "16px" }}>Clearer Ride Map</h3>
          <p style={{ margin: 0, fontSize: "14px", opacity: 0.9 }}>Area names are bigger and bolder (with a dark outline at night), and minor roads and street names fade while a ride is shown. The ride boxes now read Pickup (time and distance to A), Destination (A to B) and Trip (the total of both), and sit higher up so the route gets more room.</p>
        </article>
        <article style={{ background: "rgba(0,0,0,0.2)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#35f1bd", fontSize: "16px" }}>Clean Screen</h3>
          <p style={{ margin: 0, fontSize: "14px", opacity: 0.9 }}>While a ride is on the map, every other button hides so the map gets the full screen. Press the small Ride details button to show the last ride, and press it again to go back to the normal map with all buttons. Switch it off in Settings → Live offers.</p>
        </article>
        <article style={{ background: "rgba(0,0,0,0.2)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#35f1bd", fontSize: "16px" }}>Faster First Job</h3>
          <p style={{ margin: 0, fontSize: "14px", opacity: 0.9 }}>The page now gets ready for jobs before they arrive: it opens the postcode and route connections at start (and keeps them warm every 4 minutes), saves the zoomed-out map tiles around you once, and switches area names on instantly instead of making the map re-read its tiles.</p>
        </article>
        <article style={{ background: "rgba(0,0,0,0.2)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#35f1bd", fontSize: "16px" }}>JOB Button After Refresh</h3>
          <p style={{ margin: 0, fontSize: "14px", opacity: 0.9 }}>The JOB button now loads your most recent offer when the page opens, so it is there after a refresh. The postcode watermark keeps its last reading while a job is shown instead of briefly showing a rough guess afterwards. Jobs place faster: postcode and area lookups run together, and postcodes already looked up are remembered.</p>
        </article>
        <article style={{ background: "rgba(0,0,0,0.2)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#35f1bd", fontSize: "16px" }}>Offer Map Fixes &amp; Steady Street Names</h3>
          <p style={{ margin: 0, fontSize: "14px", opacity: 0.9 }}>When the phone misses the times or miles, To A and Trip are estimated from the route (marked ≈). The big postcode watermark hides while an offer is shown so town names stay readable, and the note says which pin is approximate. Area names (suburbs, neighbourhoods, hamlets) and full-strength village names show while a job is on the map. The pickup and destination postcodes sit beside A and B (switch off in Settings → Live offers). Pins and a dashed line appear straight away while the road route loads. The JOB button now sits first in the row and works as a toggle: press to show the last job (no timer), press again to hide it. Street names no longer slide along the road when the map zooms or new map tiles load.</p>
        </article>
        <article style={{ background: "rgba(0,0,0,0.2)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#35f1bd", fontSize: "16px" }}>Offers On The Main Map</h3>
          <p style={{ margin: 0, fontSize: "14px", opacity: 0.9 }}>Live offers now draw A, B and the route straight onto the main map, zoomed out with town and village names, instead of a pop-up window. Small boxes show distance to A, trip miles and a discreet fare. Reservations and multi-stop rides flash a red warning. The offer hides itself after the time set in Settings (Live offers, default 20 s), and the JOB button brings the last offer back.</p>
        </article>
        <article style={{ background: "rgba(0,0,0,0.2)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#35f1bd", fontSize: "16px" }}>Live Uber Offers</h3>
          <p style={{ margin: 0, fontSize: "14px", opacity: 0.9 }}>Offers read by the UberIntel phone app pop up here within seconds while you are signed in, showing fare, pickup, destination and a route map. Details the phone reads a moment later (times, destination) fill in on the open offer.</p>
        </article>
        <article style={{ background: "rgba(0,0,0,0.2)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#35f1bd", fontSize: "16px" }}>Offer Map</h3>
          <p style={{ margin: 0, fontSize: "14px", opacity: 0.9 }}>Pickup (A) and destination (B) on a map with the driving route, plus discreet £ per mile and £ per hour. Fare and rates are kept small because passengers can see the screen. Try it with ?offer=demo.</p>
        </article>
        <article style={{ background: "rgba(0,0,0,0.2)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#35f1bd", fontSize: "16px" }}>West Midlands Average Speed Zones</h3>
          <p style={{ margin: 0, fontSize: "14px", opacity: 0.9 }}>All 26 West Midlands Average Speed Zone corridors across Wolverhampton, the Black Country, Birmingham, Solihull, and Coventry are highlighted in solid Magenta with live zone HUD warnings.</p>
        </article>
        <article style={{ background: "rgba(0,0,0,0.2)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#35f1bd", fontSize: "16px" }}>Christmas Shiny Metallic Bauble Theme 🎄</h3>
          <p style={{ margin: 0, fontSize: "14px", opacity: 0.9 }}>Map controls are styled as 3D jewel-toned metallic Christmas baubles with golden caps and hanging rings (toggleable in Settings).</p>
        </article>
        <article style={{ background: "rgba(0,0,0,0.2)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#35f1bd", fontSize: "16px" }}>Road Widths &amp; Labels</h3>
          <p style={{ margin: 0, fontSize: "14px", opacity: 0.9 }}>Road widths increased by 10% and road name labels reduced by 10% so names sit cleanly inside road casings.</p>
        </article>
        <article style={{ background: "rgba(0,0,0,0.2)", padding: "12px", borderRadius: "8px", border: "1px solid rgba(255,255,255,0.1)" }}>
          <h3 style={{ margin: "0 0 4px", color: "#35f1bd", fontSize: "16px" }}>Shift Tracking</h3>
          <p style={{ margin: 0, fontSize: "14px", opacity: 0.9 }}>You can now start and end multiple shifts in a day to track your true active £/hr. Check your shift history from the Dashboard!</p>
        </article>
      </div>
      <footer>
        <button type="button" onClick={onClose} style={{ gridColumn: "1 / -1" }}>CLOSE</button>
      </footer>
    </section>
  );
}
