"""The publications the hall of fame opens with, and what is on the wall right now.

Collected in December 2026 from the author's page at the Applied Physics Laboratory, Crossref, OpenAlex (author A5019521197)
and the University of Washington library, and each one checked to be by the same person. A preprint of a paper is left out when the paper
itself is here. The summaries are written for this site, not copied from the abstracts.

PICTURES ARE LINKED, NEVER COPIED. The ones here come from articles under a Creative Commons licence, which `credit`
says. Anything without one gets a drawn cover (admin-app/src/pages/fame/Cover.tsx).
"""
LEAD = "Roxanne J. Carini"
CHICKADEL, JESSUP, NEWTON = "C. Chris Chickadel", "Andrew T. Jessup", "Jan Newton"
BUOY_TEAM = ["Sheyna Wisdom", "Melissa Iwamoto", LEAD, "Jordan Watson", "Sebastien Boulay", "Duncan Mactavish", "Jennifer Hagen",
             "Joe Schumacker", "Dua Rudolph", "Dolores deBrum-Kattil", "Pua Tuaua", "Eric Brown"]

KNOWN = (
    {"publicationId": "gliders-dungeness-crab", "year": 2025, "kind": "article",
     "title": "Using gliders to track low dissolved oxygen water in Dungeness crab habitat in partnership with Quinault Indian Nation",
     "authors": [LEAD, "Joe Schumacker", "Jack Barth", "Charles Seaton", "Mary R. Gradoville", NEWTON],
     "venue": "Benefits of Ocean Observing Catalog 3(1)", "doi": "10.15351/3068-2320.1119",
     "url": "https://doi.org/10.15351/3068-2320.1119",
     "summary": "Underwater gliders off central Washington, on routes guided by the Quinault Indian Nation, look for the low-oxygen "
                "water that kills Dungeness crab. A typical mission lasts 15 days and gives over 3,100 profiles along more than "
                "400 km, from about 30 m deep out to the shelf break near 200 m. Water with 1.4 ml/L of oxygen or less counts as "
                "hypoxic. In one mission it reached the middle of the shelf, about 40 to 70 m deep, but not inshore of about "
                "35 m. Near-real-time plots help managers decide when to close a crab fishery."},
    {"publicationId": "liveocean", "year": 2025, "kind": "article", "title": "LiveOcean",
     "authors": ["Parker MacCready", "Jilian Xiong", LEAD, NEWTON],
     "venue": "Benefits of Ocean Observing Catalog 3(1)", "doi": "10.15351/3068-2320.1117",
     "url": "https://doi.org/10.15351/3068-2320.1117",
     "summary": "LiveOcean is a computer model of currents and water chemistry in the Salish Sea and off the Pacific Northwest. It "
                "makes a three-day forecast every day, used for low oxygen, ocean acidification, harmful algal blooms and treated "
                "sewage, and keeps an archive of more than ten years of past conditions for research."},
    {"publicationId": "backyard-buoys-oceanography", "year": 2025, "kind": "article",
     "title": "Backyard Buoys: Meeting Needs of Coastal, Indigenous Communities Through Co-Design and Co-Production",
     "authors": [NEWTON, *BUOY_TEAM, "Scott Burch", "John Hopson Jr.", "Jenny Evans"],
     "venue": "Oceanography 38(1), 91-93", "doi": "10.5670/oceanog.2025.105",
     "url": "https://tos.org/oceanography/article/backyard-buoys-meeting-needs-of-coastal-indigenous-communities-through-co-design-and-co-production",
     "picture": "https://tos.org/oceanography/assets/images/content/38-1-newton1-f1.jpg",
     "credit": "Figure 1, Newton et al. 2025, CC BY 4.0",
     "summary": "Coastal Indigenous communities in Alaska, the Pacific Islands and the Pacific Northwest look after low-cost wave buoys in "
                "their own waters, and chose to share the data publicly. Communities, companies and three regional observing networks "
                "designed the project together. When it was written there had been over 25 deployments. The buoys measure wave height, period and "
                "direction, sea surface temperature and air pressure, and last about 3 to 5 years."},
    {"publicationId": "backyard-buoys-co-design-talk", "year": 2025, "kind": "conference",
     "title": "Backyard Buoys: meeting coastal Indigenous community needs for wave data through co-design and co-production",
     "authors": [NEWTON, *BUOY_TEAM, "John Hopson Jr.", "Jenny Evans"],
     "venue": "One Ocean Science Congress 2025, Nice", "doi": "10.5194/oos2025-1328",
     "url": "https://doi.org/10.5194/oos2025-1328",
     "summary": "How low-cost buoys and data apps that need little bandwidth were designed with the communities that use them. Covers "
                "deployment, permits and looking after the buoys, and how the work carries on after the project ends."},
    {"publicationId": "backyard-buoys-citizen-scientists", "year": 2025, "kind": "conference",
     "title": "Backyard Buoys: supporting the next generation of citizen ocean scientists",
     "authors": ["Sebastien Boulay", NEWTON, "Sheyna Wisdom", "Melissa Iwamoto", LEAD, "Jordan Watson"],
     "venue": "One Ocean Science Congress 2025, Nice", "doi": "10.5194/oos2025-813",
     "url": "https://doi.org/10.5194/oos2025-813",
     "summary": "Backyard Buoys as a way to teach: young people in Indigenous and coastal communities learn ocean science by working with "
                "low-cost wave buoys, alongside the regional ocean observing networks."},
    {"publicationId": "multi-stressor", "year": 2021, "kind": "article",
     "title": "Multi-Stressor Observations and Modeling to Build Understanding of and Resilience to the Coastal Impacts of Climate Change",
     "authors": [NEWTON, "Parker MacCready", "Samantha Siedlecki", "Dana Manalang", "John Mickett", "Simone Alin", "Joe Schumacker",
                 "Jennifer Hagen", "Stephanie Moore", "Adrienne Sutton", LEAD],
     "venue": "Oceanography 34(4) supplement, 86-87", "doi": "10.5670/oceanog.2021.supplement.02-31",
     "url": "https://tos.org/oceanography/article/multi-stressor-observations-and-modeling-to-build-understanding-of-and-resilience-to-the-coastal-impacts-of-climate-change",
     "picture": "https://tos.org/oceanography/assets/images/content/oceanObs-newton-f3.jpg",
     "credit": "Figure 3, Newton et al. 2021, CC BY 4.0",
     "summary": "Harmful algal blooms, acidification, marine heatwaves and low oxygen reach the Pacific Northwest coast more often and "
                "more strongly, and often together. The article shows how buoys, the LiveOcean and J-SCOPE forecasts and open data "
                "help communities prepare. Its examples include the 2015 algal bloom that closed crab fisheries, and two low-oxygen moorings "
                "set out with the Quileute Tribe in June 2021."},
    {"publicationId": "marine-life-observing", "year": 2021, "kind": "article",
     "title": "Establishing the Foundation for the Global Observing System for Marine Life",
     "authors": ["Erin V. Satterthwaite", "Nicholas J. Bax", "Patricia Miloslavich", "Lavenia Ratnarajah", "Gabrielle Canonico",
                 "Daniel Dunn", "Samantha E. Simmons", LEAD, "Karen Evans", "Valerie Allain", "Ward Appeltans", "Sonia Batten",
                 "Lisandro Benedetti-Cecchi", "Anthony T. F. Bernard", "Sky Bristol", "Abigail Benson", "Pier Luigi Buttigieg",
                 "Leopoldo Cavaleri Gerhardinger", "Sanae Chiba", "Tammy E. Davies", "J. Emmett Duffy", "Alfredo Giron-Nava",
                 "Astrid J. Hsu", "Alexandra C. Kraberg", "Raphael M. Kudela", "Dan Lear", "Enrique Montes",
                 "Frank E. Muller-Karger", "Todd D. O'Brien", "David Obura", "Pieter Provoost", "Sara Pruckner",
                 "Lisa-Maria Rebelo", "Elizabeth R. Selig", "Olav Sigurd Kjesbu", "Craig Starger", "Rick D. Stuart-Smith",
                 "Marjo Vierros", "John Waller", "Lauren V. Weatherdon", "Tristan P. Wellman", "Anna Zivian"],
     "venue": "Frontiers in Marine Science 8, 737416", "doi": "10.3389/fmars.2021.737416",
     "url": "https://doi.org/10.3389/fmars.2021.737416",
     "picture": "https://www.frontiersin.org/files/Articles/737416/xml-images/fmars-08-737416-g001.webp",
     "credit": "Figure 1, Satterthwaite et al. 2021, CC BY",
     "summary": "A survey of who watches life in the sea, and where. Of 371 answers, 203 came from active programs that had run for "
                "more than five years. Together they cover about 7% of the ocean surface, mostly along the coasts of the US, Canada, Europe "
                "and Australia. Two thirds share their data, in many different ways. The authors propose four steps towards one coordinated system."},
    {"publicationId": "breaking-onset-1", "year": 2021, "kind": "article",
     "title": "Surf Zone Waves at the Onset of Breaking: 1. LIDAR and IR Data Fusion Methods",
     "authors": [LEAD, CHICKADEL, JESSUP], "venue": "Journal of Geophysical Research: Oceans 126(4), e2020JC016934",
     "doi": "10.1029/2020JC016934", "url": "https://doi.org/10.1029/2020JC016934",
     "summary": "How to follow single waves as they start to break, by combining a laser scanner with heat-sensing cameras at Duck, North "
                "Carolina. The method finds breaking, tells spilling from plunging waves, and measures height, speed and slope. It was used on over "
                "2,600 waves that did not break and 1,600 that did. For 413 spilling and 111 plunging waves, the start of breaking itself was seen."},
    {"publicationId": "breaking-onset-2", "year": 2021, "kind": "article",
     "title": "Surf Zone Waves at the Onset of Breaking: 2. Predicting Breaking and Breaker Type",
     "authors": [LEAD, CHICKADEL, JESSUP], "venue": "Journal of Geophysical Research: Oceans 126(4), e2020JC016935",
     "doi": "10.1029/2020JC016935", "url": "https://doi.org/10.1029/2020JC016935",
     "summary": "When will a wave break, and how? The ratio of wave height to water depth peaks close to the start of breaking: 0.73 to 0.81 "
                "for plunging waves and 0.63 to 0.71 for spilling ones. The face of the wave is steepest then too, about 30 degrees for "
                "plunging and 22 for spilling. Height, depth and slope together give a simple threshold for breaking, and show which kind it is likely to be."},
    {"publicationId": "breaking-onset-data", "year": 2020, "kind": "dataset",
     "title": "Dataset to support \"Surf Zone Waves at the Onset of Breaking: 1. LIDAR and IR Data Fusion Methods\"",
     "authors": [LEAD], "venue": "University of Washington ResearchWorks", "url": "https://hdl.handle.net/1773/46586",
     "summary": "The laser scans, heat-sensing pictures, wind and wave measurements and sea floor surveys behind both 2021 papers on "
                "breaking waves. Collected in November 2016 at the US Army Corps of Engineers' Field Research Facility in Duck, North Carolina."},
    {"publicationId": "optical-wave-gauging", "year": 2020, "kind": "article",
     "title": "Optical wave gauging using deep neural networks",
     "authors": ["Daniel Buscombe", LEAD, "Shawn R. Harrison", CHICKADEL, "Jonathan A. Warrick"],
     "venue": "Coastal Engineering 155, 103593", "doi": "10.1016/j.coastaleng.2019.103593",
     "url": "https://doi.org/10.1016/j.coastaleng.2019.103593",
     "summary": "A neural network reads wave height and period straight from a camera picture. With heat-sensing pictures the typical "
                "error was 0.14 m in height and 0.41 s in period. With ordinary color pictures taken at an angle it was 0.11 m and 0.81 s. One picture takes under a tenth of a "
                "second on a modest computer. In conditions it had not learned from, height still held up reasonably well, but period did not. "
                "Free preprint: https://doi.org/10.31223/osf.io/qw4e3. Code: https://github.com/dbuscombe-usgs/OpticalWaveGauging_DNN"},
    {"publicationId": "classifying-breaking", "year": 2019, "kind": "article",
     "title": "A Data-Driven Approach to Classifying Wave Breaking in Infrared Imagery",
     "authors": ["Daniel Buscombe", LEAD], "venue": "Remote Sensing 11(7), 859", "doi": "10.3390/rs11070859",
     "url": "https://doi.org/10.3390/rs11070859",
     "picture": "https://mdpi-res.com/remotesensing/remotesensing-11-00859/article_deploy/html/images/remotesensing-11-00859-g001-550.jpg",
     "credit": "Figure 1, Buscombe and Carini 2019, CC BY 4.0",
     "summary": "Neural networks sort heat-sensing pictures of the surf into waves that are not breaking, spilling or plunging. The simplest of six "
                "networks did best: right 89% of the time, and 93% when it also learned from altered copies of the pictures. For plunging waves "
                "it looked mostly at the crest and the streaks on the back of the wave."},
    {"publicationId": "phd-thesis", "year": 2019, "kind": "thesis",
     "title": "Geometry, Kinematics & Energetics of Surf Zone Waves Near the Onset of Breaking Using Remote Sensing",
     "authors": [LEAD], "venue": "PhD thesis, University of Washington", "url": "https://hdl.handle.net/1773/43651",
     "summary": "Heat-sensing cameras and a laser scanner followed over 4,200 waves at Duck, North Carolina, close to the moment they broke. The "
                "ratio of wave height to depth peaks there, at 0.7 to 0.8 for plunging and 0.6 to 0.7 for spilling waves. Just after "
                "breaking starts, plunging waves lose their energy about 40% faster than spilling ones."},
    {"publicationId": "knauss-story", "year": 2019, "kind": "story",
     "title": "Learning to Swim with the Big \"Fish\" (Marine Mammals)", "authors": [LEAD], "venue": "NOAA Sea Grant, Knauss blog",
     "url": "https://seagrant.noaa.gov/Learning-to-Swim-with-the-Big-Fish-Marine-Mammals/",
     "summary": "A year as a Knauss Marine Policy Fellow at the Marine Mammal Commission, told by a wave scientist: letters to federal agencies "
                "on Navy sonar and wind farms, work towards sharing marine mammal data around the world, and briefing Hawaii's congressional "
                "offices on monk seals."},
    {"publicationId": "agu-2018-breakers", "year": 2018, "kind": "conference",
     "title": "Remote Sensing of Spilling and Plunging Breakers in the Surf Zone", "authors": [LEAD, CHICKADEL, JESSUP],
     "venue": "AGU Fall Meeting 2018, EP54B-27", "url": "https://ui.adsabs.harvard.edu/abs/2018AGUFMEP54B..27C/abstract",
     "summary": ""},
    {"publicationId": "osm-2016-wave-forcing", "year": 2016, "kind": "conference",
     "title": "Remote Sensing Characterization of Two-dimensional Wave Forcing in the Surf Zone", "authors": [LEAD, CHICKADEL, JESSUP],
     "venue": "Ocean Sciences Meeting 2016, EC14C-1007", "url": "https://ui.adsabs.harvard.edu/abs/2016AGUOSEC14C1007C/abstract",
     "summary": ""},
    {"publicationId": "town-hall-2016", "year": 2016, "kind": "talk", "title": "Breaking Waves, the Coastal Environment",
     "authors": [LEAD], "venue": "UW Science Now, Town Hall Seattle", "url": "https://www.youtube.com/watch?v=aurgIdm_834",
     "summary": "A talk for everybody, on video, about how waves break and what currents they make at the beach."},
    {"publicationId": "wave-energy-infrared", "year": 2015, "kind": "article",
     "title": "Estimating wave energy dissipation in the surf zone using thermal infrared imagery",
     "authors": [LEAD, CHICKADEL, JESSUP, "Jim Thomson"], "venue": "Journal of Geophysical Research: Oceans 120(6), 3937-3957",
     "doi": "10.1002/2014JC010561", "url": "https://doi.org/10.1002/2014JC010561",
     "summary": "Foam from breaking waves stands out in heat-sensing pictures. Measuring the length of each breaking wave's roller in them shows "
                "how much energy the waves lose: about 40 to 69% of what arrives, across the surf zone at Duck, North Carolina. More "
                "breaks over the sandbar at low tide, as instruments in the water showed too. The result agrees with a formula used in nearshore models."},
    {"publicationId": "masters-thesis", "year": 2014, "kind": "thesis",
     "title": "Estimating Energy Dissipation Due to Wave Breaking in the Surf Zone Using Infrared Imagery", "authors": [LEAD],
     "venue": "Master's thesis, University of Washington", "url": "https://hdl.handle.net/1773/26517",
     "summary": "The first version of the infrared method, on the Surf Zone Optics experiment of 2010 at Duck, North Carolina. It put the energy lost "
                "to breaking at about 25 to 36% of what arrives. The 2015 paper took this further."},
    {"publicationId": "agu-2012-foam-map", "year": 2012, "kind": "conference",
     "title": "Mapping wave breaking and residual foam using infrared remote sensing", "authors": [LEAD, JESSUP, CHICKADEL],
     "venue": "AGU Fall Meeting 2012, OS21B-1694", "url": "https://ui.adsabs.harvard.edu/abs/2012AGUFMOS21B1694C/abstract",
     "summary": ""},
    {"publicationId": "agu-2012-emissivity", "year": 2012, "kind": "conference",
     "title": "Infrared Measurements of the Emissivity of Seawater and Foam", "authors": ["Ruth A. Branch", CHICKADEL, JESSUP, LEAD],
     "venue": "AGU Fall Meeting 2012, OS13E-1782", "url": "https://ui.adsabs.harvard.edu/abs/2012AGUFMOS13E1782B/abstract",
     "summary": ""},
)
SHIPPED = {item["publicationId"]: item for item in KNOWN}


def everything(store):
    """Every publication, taken down or not, newest first. Of one that ships with the site only `hidden` is stored."""
    items = dict(SHIPPED)
    for row in store.all("publications"):
        items[row["publicationId"]] = {**row, **SHIPPED.get(row["publicationId"], {})}
    return sorted(items.values(), key=lambda item: (-item["year"], item["title"].lower()))


def on_the_wall(store):
    return [item for item in everything(store) if not item.get("hidden")]


def as_rows(store):
    """The `publications` table of the data workspace. Who added a publication stays out of it."""
    for item in on_the_wall(store):
        yield {"id": item["publicationId"], "title": item["title"], "authors": "; ".join(item["authors"]), "year": item["year"],
               "kind": item["kind"], "venue": item.get("venue"), "summary": item.get("summary") or None, "url": item["url"],
               "doi": item.get("doi")}
