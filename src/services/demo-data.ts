import { randomBytes } from "node:crypto";
import { ObjectId } from "mongodb";
import { clientUrl } from "../config.js";
import { findDistrict } from "../data/districts.js";
import { EVENT_PHOTOS } from "../data/event-photos.js";
import { liveStart } from "./live-demo.js";
import { collections, getDb } from "../db.js";
import type { EventDoc, EventType, ParticipantDoc, UserInfo } from "../types.js";

const CLIENT_URL = clientUrl();
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const DHAKA_OFFSET = 6 * HOUR;

const COVER_SLUGS: Record<EventType, string> = {
  "Winter Clothes": "winter-clothes",
  "Food Distribution": "food-distribution",
  "Flood Relief": "flood-relief",
  Cleanup: "cleanup",
  Plantation: "plantation",
  "Health Camp": "health-camp",
  Education: "education",
  "Blood Donation Camp": "blood-donation-camp",
  Other: "other",
};

const slugify = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const photoUrl = (key: string) => `${CLIENT_URL}/photos/events/${key}.jpg`;

function thumbnailFor(type: EventType, slug: string) {
  return EVENT_PHOTOS[slug] ? photoUrl(slug) : `${CLIENT_URL}/covers/${COVER_SLUGS[type]}.svg`;
}

const GROUPS: UserInfo[] = [
  { id: "seed-org-mirpur", name: "Mirpur Volunteers Circle", email: "mirpur.circle@example.org" },
  { id: "seed-org-shobuj", name: "Shobuj Haat Youth Club", email: "shobuj.haat@example.org" },
  { id: "seed-org-ctg", name: "Chattogram Hope Collective", email: "ctg.hope@example.org" },
  { id: "seed-org-sylhet", name: "Sylhet Rising", email: "sylhet.rising@example.org" },
  { id: "seed-org-rajshahi", name: "Rajshahi Green Hands", email: "green.hands@example.org" },
  { id: "seed-org-du", name: "Campus Care Club", email: "campus.care@example.org" },
  { id: "seed-org-teesta", name: "Teesta Char Volunteers", email: "teesta.char@example.org" },
  { id: "seed-org-coast", name: "Coastal Green Bangladesh", email: "coastal.green@example.org" },
];

const VOLUNTEER_NAMES = [
  "Arif Hossain", "Sadia Islam", "Rafiq Uddin", "Farhana Akter", "Mehedi Hasan", "Tasnim Rahman", "Nafis Chowdhury",
  "Jannatul Ferdous", "Imran Kabir", "Sumaiya Khan", "Rakib Hasan", "Lamia Sultana", "Tanzil Ahmed", "Mithila Das",
  "Shuvo Saha", "Anika Tabassum", "Zubair Alam", "Priya Barua", "Sabbir Rahman", "Nabila Haque",
  "Tahmid Islam", "Rumana Akhter", "Fahim Shahriar", "Sharmin Sultana", "Ashik Mahmud", "Nusaiba Karim", "Joy Sarker",
  "Mahbuba Rahman", "Ridwan Hossain", "Tanjila Ahmed", "Sajid Hasan", "Ayesha Siddika", "Raihan Kabir", "Moumita Paul",
  "Fardin Ahmed", "Israt Jahan", "Shakil Mia", "Tania Begum", "Naimur Rahman", "Sanjida Haque", "Arnob Dey",
  "Ruksana Parvin", "Habibur Rahman", "Lubna Yasmin", "Emon Chowdhury",
];
const VOLUNTEERS: UserInfo[] = VOLUNTEER_NAMES.map((name, i) => ({
  id: `seed-vol-${i + 1}`,
  name,
  email: `volunteer${i + 1}@example.org`,
}));

type Spec = {
  title: string;
  type: EventType;
  customType?: string;
  district: string;
  area: string;
  lat: number;
  lng: number;
  inDays: number;
  hour: number;
  durationHours: number;
  capacity: number | null;
  joined: number;
  organizer: number | "demo";
  description: string;
  meetingPoint: string;
  items: string[];
  live?: boolean;
};

const UPCOMING: Spec[] = [
  { title: "Winter clothes drive for Mirpur 10 families", type: "Winter Clothes", district: "Dhaka", area: "Mirpur 10", lat: 23.8069, lng: 90.3687, inDays: 2, hour: 9, durationHours: 3, capacity: 25, joined: 18, organizer: 0, description: "We are handing out warm clothes and blankets to families living in the low-income settlements behind Mirpur 10 roundabout. Volunteers will help sort sizes, keep the queue calm and make sure elderly people are served first.", meetingPoint: "In front of Mirpur 10 metro station, exit 2", items: ["Warm clothes in good condition", "Water bottle", "Mask"] },
  { title: "Blanket distribution in Pallabi", type: "Winter Clothes", district: "Dhaka", area: "Pallabi", lat: 23.8231, lng: 90.3644, inDays: 4, hour: 18, durationHours: 2.5, capacity: 20, joined: 20, organizer: 1, description: "An evening blanket distribution for rickshaw pullers and night guards in Pallabi. The event is currently full, but join the waitlist and you will get a spot automatically if someone drops out.", meetingPoint: "Pallabi thana gate", items: ["Torch or phone light", "Warm jacket"] },
  { title: "Warm clothes for Mohammadpur Geneva Camp", type: "Winter Clothes", district: "Dhaka", area: "Mohammadpur", lat: 23.7662, lng: 90.3589, inDays: 5, hour: 10, durationHours: 3, capacity: 30, joined: 11, organizer: "demo", description: "A morning drive in Mohammadpur for families who face the cold in tin-roofed rooms. We already have 300 donated sweaters and need hands to sort, pack and hand them out with dignity.", meetingPoint: "Bihari Camp community hall, Block C", items: ["Gloves", "Water bottle"] },
  { title: "Uttara sector 10 winter kit packing", type: "Winter Clothes", district: "Dhaka", area: "Uttara", lat: 23.8759, lng: 90.3795, inDays: 6, hour: 15, durationHours: 3, capacity: 40, joined: 14, organizer: 5, description: "We are packing 500 winter kits (blanket, socks, cap) that will later travel to the north. Light work, good music and a lot of folding. Perfect first event for new volunteers.", meetingPoint: "Uttara sector 10 community centre", items: ["Nothing needed, just come"] },
  { title: "Old Dhaka night blanket walk", type: "Winter Clothes", district: "Dhaka", area: "Sadarghat", lat: 23.7085, lng: 90.4074, inDays: 8, hour: 21, durationHours: 3, capacity: 15, joined: 9, organizer: 0, description: "A late-evening walk from Sadarghat to Babubazar handing blankets to people sleeping outside. We move in small groups with a team lead each.", meetingPoint: "Sadarghat launch terminal, main gate", items: ["Warm clothes", "Comfortable shoes"] },
  { title: "Kamrangirchar winter clothes drive", type: "Winter Clothes", district: "Dhaka", area: "Kamrangirchar", lat: 23.7187, lng: 90.372, inDays: 9, hour: 10, durationHours: 3, capacity: 25, joined: 6, organizer: 1, description: "Distribution of children's winter clothes at three schools in Kamrangirchar. Volunteers help match sizes and record what was given.", meetingPoint: "Kamrangirchar high school field", items: ["Water bottle"] },
  { title: "Korail slum blanket drive", type: "Winter Clothes", district: "Dhaka", area: "Korail", lat: 23.7808, lng: 90.4058, inDays: 11, hour: 9, durationHours: 3, capacity: 30, joined: 12, organizer: 5, description: "Blankets and warm shawls for elderly residents of Korail. Community leaders have already listed households so nobody is missed and nobody gets twice.", meetingPoint: "Korail boat ghat, Gulshan side", items: ["Mask", "Water bottle"] },
  { title: "Tongi rail-side winter support", type: "Winter Clothes", district: "Gazipur", area: "Tongi", lat: 23.8915, lng: 90.4023, inDays: 10, hour: 16, durationHours: 2.5, capacity: 20, joined: 5, organizer: 1, description: "Warm clothes for families living along the Tongi railway line. Short, focused distribution before dark.", meetingPoint: "Tongi railway station, platform 1", items: ["Warm jacket"] },
  { title: "Kurigram char winter relief", type: "Winter Clothes", district: "Kurigram", area: "Chilmari char", lat: 25.5537, lng: 89.6828, inDays: 15, hour: 8, durationHours: 6, capacity: 12, joined: 3, organizer: "demo", description: "The chars of Kurigram are among the coldest places in the country and get very few drives. A two-day trip by boat to reach families in Chilmari. Travel and food are arranged; we need committed volunteers.", meetingPoint: "Chilmari river port", items: ["Warm clothes for yourself", "Power bank", "National ID"] },
  { title: "Food packs for rickshaw pullers in Farmgate", type: "Food Distribution", district: "Dhaka", area: "Farmgate", lat: 23.7577, lng: 90.3897, inDays: 3, hour: 13, durationHours: 2, capacity: 20, joined: 8, organizer: 5, description: "Lunch packs and cold water for rickshaw pullers and day labourers around Farmgate. Volunteers hand out packs at four corners.", meetingPoint: "Farmgate foot over-bridge", items: ["Cap", "Water bottle"] },
  { title: "Iftar-style community meal in Jatrabari", type: "Food Distribution", district: "Dhaka", area: "Jatrabari", lat: 23.7104, lng: 90.4344, inDays: 12, hour: 17, durationHours: 3, capacity: 35, joined: 13, organizer: 0, description: "A shared evening meal for 400 people in Jatrabari. We need help with serving, cleaning up and keeping lines orderly.", meetingPoint: "Jatrabari flyover, west end", items: ["Apron if you have one"] },
  { title: "Agrabad food bank sorting day", type: "Food Distribution", district: "Chattogram", area: "Agrabad", lat: 22.3263, lng: 91.8124, inDays: 7, hour: 10, durationHours: 4, capacity: 25, joined: 10, organizer: 2, description: "Sorting rice, lentils and oil into family packs for 150 households in Chattogram's dockside neighbourhoods.", meetingPoint: "Agrabad community centre, ground floor", items: ["Water bottle"] },
  { title: "Buriganga riverbank cleanup", type: "Cleanup", district: "Dhaka", area: "Kamrangirchar", lat: 23.7121, lng: 90.3842, inDays: 5, hour: 7, durationHours: 3, capacity: 40, joined: 22, organizer: 1, description: "Collecting plastic and polythene from the Buriganga bank before it washes into the river. Gloves, bags and tools are provided.", meetingPoint: "Kamrangirchar bridge, Lalbagh side", items: ["Closed shoes", "Cap", "Water bottle"] },
  { title: "Dhanmondi lake morning cleanup", type: "Cleanup", district: "Dhaka", area: "Dhanmondi", lat: 23.7461, lng: 90.3742, inDays: 1, hour: 7, durationHours: 2, capacity: null, joined: 15, organizer: "demo", description: "A quick two-hour cleanup around Dhanmondi lake before the morning walkers arrive. Open to everyone, no limit on numbers.", meetingPoint: "Rabindra Sarobar stage", items: ["Gloves if you have them"] },
  { title: "Patenga beach plastic cleanup", type: "Cleanup", district: "Chattogram", area: "Patenga", lat: 22.24, lng: 91.795, inDays: 14, hour: 8, durationHours: 3, capacity: 50, joined: 17, organizer: 2, description: "Clearing plastic waste from Patenga beach after the weekend crowds. We weigh what we collect and share the numbers afterwards.", meetingPoint: "Patenga beach entry point 1", items: ["Hat", "Sunscreen", "Water bottle"] },
  { title: "Surma riverbank cleanup", type: "Cleanup", district: "Sylhet", area: "Kean Bridge", lat: 24.8892, lng: 91.8676, inDays: 6, hour: 8, durationHours: 3, capacity: 30, joined: 9, organizer: 3, description: "Removing rubbish from the Surma riverbank near Kean Bridge with local school students.", meetingPoint: "Kean Bridge, Sylhet city side", items: ["Closed shoes"] },
  { title: "Padma riverside tree planting", type: "Plantation", district: "Rajshahi", area: "Padma riverbank", lat: 24.3636, lng: 88.6241, inDays: 9, hour: 8, durationHours: 3, capacity: 30, joined: 12, organizer: 4, description: "Planting 300 native saplings along the Padma embankment. Every volunteer adopts five trees and checks on them monthly.", meetingPoint: "T-Badh, Rajshahi", items: ["Cap", "Water bottle"] },
  { title: "Campus green belt planting", type: "Plantation", district: "Dhaka", area: "Shahbag", lat: 23.7383, lng: 90.3958, inDays: 13, hour: 8, durationHours: 2.5, capacity: 50, joined: 21, organizer: 5, description: "Planting fruit and shade trees along the campus green belt with student clubs.", meetingPoint: "TSC roundabout", items: ["Gloves"] },
  { title: "Mymensingh Brahmaputra bank plantation", type: "Plantation", district: "Mymensingh", area: "Brahmaputra park", lat: 24.7605, lng: 90.4073, inDays: 18, hour: 8, durationHours: 3, capacity: 25, joined: 4, organizer: 4, description: "Planting saplings to stop erosion along the Brahmaputra riverside park.", meetingPoint: "Joynul Abedin park gate", items: ["Water bottle"] },
  { title: "Sunamganj flood preparedness kits", type: "Flood Relief", district: "Sunamganj", area: "Tahirpur", lat: 25.0857, lng: 91.1738, inDays: 16, hour: 9, durationHours: 5, capacity: 20, joined: 6, organizer: 3, description: "Packing and delivering flood preparedness kits (dry food, water purification tablets, oral saline) to haor villages before the season.", meetingPoint: "Tahirpur upazila parishad", items: ["Raincoat", "Sandals"] },
  { title: "Feni relief warehouse packing", type: "Flood Relief", district: "Feni", area: "Feni Sadar", lat: 23.0159, lng: 91.3976, inDays: 20, hour: 10, durationHours: 4, capacity: 30, joined: 7, organizer: 2, description: "Restocking relief packs for remote villages that were missed in the last floods. We plan routes with local guides so packs reach the inner villages, not only the highway.", meetingPoint: "Feni Sadar college ground", items: ["Water bottle"] },
  { title: "Free health camp in Korail", type: "Health Camp", district: "Dhaka", area: "Korail", lat: 23.7795, lng: 90.4071, inDays: 7, hour: 9, durationHours: 5, capacity: 15, joined: 10, organizer: 5, description: "Doctors from a medical college run free check-ups. Volunteers handle registration, queues and medicine packing. Non-medical volunteers welcome.", meetingPoint: "Korail community school", items: ["Mask"] },
  { title: "Eye check-up camp in Rangpur", type: "Health Camp", district: "Rangpur", area: "Rangpur Sadar", lat: 25.7439, lng: 89.2752, inDays: 22, hour: 9, durationHours: 5, capacity: 15, joined: 2, organizer: 4, description: "Free eye check-ups and reading glasses for elderly people. Volunteers help with registration and guiding patients.", meetingPoint: "Rangpur town hall", items: ["Mask"] },
  { title: "Weekend reading circle in Rayer Bazar", type: "Education", district: "Dhaka", area: "Rayer Bazar", lat: 23.7476, lng: 90.3594, inDays: 3, hour: 10, durationHours: 2, capacity: 12, joined: 7, organizer: 1, description: "Reading and storytelling with children from working families. We bring the books, you bring the patience.", meetingPoint: "Rayer Bazar community library", items: ["A children's book to donate (optional)"] },
  { title: "Exam prep help for Khulna students", type: "Education", district: "Khulna", area: "Sonadanga", lat: 22.8167, lng: 89.5403, inDays: 10, hour: 15, durationHours: 3, capacity: 15, joined: 5, organizer: 2, description: "Maths and English revision sessions for SSC candidates who cannot afford private tuition.", meetingPoint: "Sonadanga free school", items: ["Pen", "Notebook"] },
  { title: "Blood donation camp at Mohakhali", type: "Blood Donation Camp", district: "Dhaka", area: "Mohakhali", lat: 23.778, lng: 90.4057, inDays: 4, hour: 10, durationHours: 5, capacity: 40, joined: 19, organizer: 5, description: "A voluntary blood donation camp with a partner blood bank. Volunteers manage registration and refreshments; donors must be 18 to 60 and healthy.", meetingPoint: "Mohakhali bus terminal, south gate", items: ["National ID", "Light breakfast before donating"] },
  { title: "Barishal launch ghat food support", type: "Food Distribution", district: "Barishal", area: "Launch ghat", lat: 22.701, lng: 90.3535, inDays: 17, hour: 12, durationHours: 3, capacity: 20, joined: 4, organizer: 2, description: "Hot meals for porters and day labourers at the Barishal launch ghat.", meetingPoint: "Barishal launch terminal", items: ["Cap"] },
  { title: "Bogura winter clothes collection", type: "Winter Clothes", district: "Bogura", area: "Satmatha", lat: 24.8465, lng: 89.3773, inDays: 19, hour: 16, durationHours: 3, capacity: 20, joined: 3, organizer: 4, description: "Collecting and sorting donated winter clothes that will go to the char areas of the Jamuna.", meetingPoint: "Satmatha crossing", items: ["Warm clothes to donate"] },
  { title: "Cox's Bazar beach cleanup", type: "Cleanup", district: "Cox's Bazar", area: "Laboni point", lat: 21.4272, lng: 92.0058, inDays: 25, hour: 7, durationHours: 3, capacity: 60, joined: 11, organizer: 2, description: "Cleaning the main beach with local surf club members.", meetingPoint: "Laboni beach point", items: ["Hat", "Water bottle"] },
  { title: "Narayanganj canal cleanup", type: "Cleanup", district: "Narayanganj", area: "Shitalakshya bank", lat: 23.6238, lng: 90.5, inDays: 12, hour: 8, durationHours: 3, capacity: 30, joined: 8, organizer: 1, description: "Clearing plastic from a blocked canal that floods homes every monsoon.", meetingPoint: "Narayanganj launch terminal", items: ["Boots or closed shoes"] },
];

UPCOMING.push(
  { title: "Stray dog vaccination day in Mohammadpur", type: "Other", customType: "Animal Welfare", district: "Dhaka", area: "Mohammadpur", lat: 23.7586, lng: 90.3615, inDays: 8, hour: 9, durationHours: 4, capacity: 15, joined: 6, organizer: 0, description: "Vets will vaccinate street dogs against rabies and mark them with a collar. Volunteers help gently guide the dogs, keep records and talk to shopkeepers who feed them. No experience needed, but you should be comfortable around dogs.", meetingPoint: "Mohammadpur town hall market, south gate", items: ["Closed shoes", "Water bottle"] },
  { title: "Afternoon visit to an elderly care home", type: "Other", customType: "Elderly Care", district: "Gazipur", area: "Bishia, Kaliakair", lat: 24.0607, lng: 90.2397, inDays: 11, hour: 14, durationHours: 3, capacity: 12, joined: 5, organizer: 5, description: "An afternoon of conversation, reading newspapers aloud, songs and tea with residents of an elderly care home. Many residents rarely get visitors, so the most useful thing you can bring is time and patience.", meetingPoint: "Care home main gate, Bishia", items: ["Newspapers or old photos to talk about (optional)"] },
);

UPCOMING.push({ title: "Community kitchen at Tejgaon", type: "Food Distribution", district: "Dhaka", area: "Tejgaon", lat: 23.7639, lng: 90.3925, inDays: 0, hour: 14, live: true, durationHours: 3, capacity: 25, joined: 14, organizer: "demo", description: "Cooking and serving a hot meal for 300 people at the Tejgaon rail colony. This is the live demo event: it is always happening now, so you can try QR check-in, attendance and the impact report at any time. It starts a fresh session every three hours.", meetingPoint: "Tejgaon rail colony field", items: ["Apron", "Water bottle"] });

type ReportSpec = { items: [string, number][]; peopleReached: number; notes: string };

const PAST: (Spec & { attendedRatio: number; report?: ReportSpec })[] = [
  { title: "Rangpur blanket drive", type: "Winter Clothes", district: "Rangpur", area: "Rangpur railway station", lat: 25.765, lng: 89.24, inDays: -5, hour: 19, durationHours: 3, capacity: 30, joined: 28, organizer: 6, attendedRatio: 0.86, description: "The first cold wave reached the north early this year. We handed out blankets to people sleeping around Rangpur railway station and the bus stands nearby, working in teams of four with a list made the day before by local volunteers.", meetingPoint: "Rangpur railway station, platform 1", items: ["Warm jacket", "Torch"], report: { items: [["Blankets", 420], ["Woollen caps", 300], ["Socks (pairs)", 300]], peopleReached: 420, notes: "We reached every person on the list plus 38 more we met on the night. Rickshaw pullers at the Jahaj company crossing asked for another round, so a second night is being planned." } },
  { title: "Farmgate lunch packs", type: "Food Distribution", district: "Dhaka", area: "Farmgate", lat: 23.7577, lng: 90.3897, inDays: -8, hour: 13, durationHours: 2, capacity: 20, joined: 19, organizer: 5, attendedRatio: 0.63, description: "Lunch packs and cold water for day labourers and rickshaw pullers around Farmgate and Karwan Bazar during a hot week.", meetingPoint: "Farmgate foot over-bridge", items: ["Cap", "Water bottle"] },
  { title: "Dhanmondi lake cleanup", type: "Cleanup", district: "Dhaka", area: "Dhanmondi", lat: 23.7461, lng: 90.3742, inDays: -12, hour: 7, durationHours: 2, capacity: null, joined: 34, organizer: "demo", attendedRatio: 0.76, description: "A two-hour morning cleanup along the walking track and the water's edge of Dhanmondi lake, finished before the morning crowd arrived. Gloves, sacks and grabbers were provided.", meetingPoint: "Rabindra Sarobar stage", items: ["Closed shoes", "Cap"], report: { items: [["Sacks of rubbish collected", 64], ["Kg of plastic sent for recycling", 180]], peopleReached: 0, notes: "Most of what we collected was single-use plastic, food wrappers and bottles. The plastic went to a recycler in Hazaribagh. We have asked the park authority for two more bins near the stage." } },
  { title: "Sylhet reading circle", type: "Education", district: "Sylhet", area: "Zindabazar", lat: 24.8965, lng: 91.8687, inDays: -15, hour: 10, durationHours: 2, capacity: 12, joined: 11, organizer: 3, attendedRatio: 0.9, description: "A Saturday reading and storytelling morning with children from tea-garden and day-labourer families, held at a community library in Zindabazar.", meetingPoint: "Zindabazar community library", items: ["A children's book to donate (optional)"], report: { items: [["Books donated to the library", 45], ["Reading kits handed out", 38]], peopleReached: 38, notes: "38 children joined, more than we expected. The library has agreed to host the circle every second Saturday, and two volunteers will lead it." } },
  { title: "Chattogram blood donation drive", type: "Blood Donation Camp", district: "Chattogram", area: "Chawkbazar", lat: 22.3601, lng: 91.838, inDays: -18, hour: 10, durationHours: 5, capacity: 30, joined: 30, organizer: 2, attendedRatio: 0.83, description: "A voluntary blood donation drive with a partner hospital blood bank. Volunteers ran registration, the waiting area and refreshments, while hospital staff handled screening and collection.", meetingPoint: "Chawkbazar, beside the college gate", items: ["National ID", "Light breakfast before donating"], report: { items: [["Bags of blood collected", 74], ["Donors screened", 96]], peopleReached: 96, notes: "74 bags were collected, 21 of them from first-time donors. Donors who were turned away at screening were given a date to come back." } },
  { title: "Mirpur 12 winter clothes drive", type: "Winter Clothes", district: "Dhaka", area: "Mirpur 12", lat: 23.8282, lng: 90.3642, inDays: -20, hour: 9, durationHours: 3, capacity: 25, joined: 24, organizer: "demo", attendedRatio: 0.8, description: "Distribution of warm clothes to families in the settlements behind Mirpur 12 bus stand. Households were listed in advance with community leaders so nobody was missed and nobody received twice.", meetingPoint: "Mirpur 12 bus stand", items: ["Water bottle", "Mask"], report: { items: [["Sweaters", 260], ["Blankets", 140], ["Children's jackets", 85]], peopleReached: 310, notes: "All listed households were reached. Elderly residents were served first, and the leftover sweaters went to the local primary school." } },
  { title: "Old Dhaka health camp", type: "Health Camp", district: "Dhaka", area: "Lalbagh", lat: 23.7189, lng: 90.3882, inDays: -25, hour: 9, durationHours: 5, capacity: 15, joined: 15, organizer: 0, attendedRatio: 0.73, description: "Free check-ups for blood pressure, blood sugar and general health in Lalbagh, run with doctors from a medical college. Volunteers handled registration, the queue and medicine packing.", meetingPoint: "Lalbagh fort gate", items: ["Mask"], report: { items: [["Patients checked", 212], ["Medicine packs given", 160], ["Referrals to hospital", 14]], peopleReached: 212, notes: "Two cases of very high blood pressure were sent straight to hospital with a volunteer. The women-only queue in the afternoon worked well and will be repeated." } },
  { title: "Gaibandha char school book drive", type: "Education", district: "Gaibandha", area: "Fulchhari char", lat: 25.195, lng: 89.63, inDays: -28, hour: 9, durationHours: 6, capacity: 12, joined: 9, organizer: 6, attendedRatio: 0.78, description: "A boat trip to two primary schools on the Brahmaputra chars of Fulchhari to deliver books, notebooks and school bags.", meetingPoint: "Fulchhari ghat", items: ["Water bottle", "Sandals"] },
  { title: "Rajshahi sapling drive", type: "Plantation", district: "Rajshahi", area: "Padma riverbank", lat: 24.3636, lng: 88.6241, inDays: -30, hour: 8, durationHours: 3, capacity: 30, joined: 29, organizer: 4, attendedRatio: 0.86, description: "Planting native saplings along the Padma embankment near T-Badh. Each volunteer adopted five trees to water and check on every month.", meetingPoint: "T-Badh, Rajshahi", items: ["Cap", "Water bottle"], report: { items: [["Saplings planted", 320], ["Tree guards fitted", 120]], peopleReached: 0, notes: "320 saplings of mahogany, neem and jarul were planted. A month later, 292 are still alive, a survival rate of 91%." } },
  { title: "Kuakata beach cleanup", type: "Cleanup", district: "Patuakhali", area: "Kuakata", lat: 21.83, lng: 90.13, inDays: -36, hour: 7, durationHours: 3, capacity: 40, joined: 37, organizer: 7, attendedRatio: 0.81, description: "Clearing plastic and fishing waste from three kilometres of Kuakata beach with local school students and hotel staff.", meetingPoint: "Kuakata zero point", items: ["Hat", "Sunscreen", "Water bottle"], report: { items: [["Kg of waste collected", 640], ["Kg of fishing net removed", 95]], peopleReached: 0, notes: "Most of the waste was plastic bottles and old fishing net. The upazila office has agreed to collect the sorted waste every week." } },
  { title: "Feni flood recovery kits", type: "Flood Relief", district: "Feni", area: "Fulgazi", lat: 23.135, lng: 91.437, inDays: -44, hour: 9, durationHours: 6, capacity: 30, joined: 30, organizer: 2, attendedRatio: 0.9, description: "Recovery kits for families in the inner villages of Fulgazi that were missed during the floods. Routes were planned with local guides so the kits went past the main road.", meetingPoint: "Fulgazi upazila parishad", items: ["Sandals", "Raincoat"], report: { items: [["Recovery kits", 350], ["Water purification tablets", 7000], ["Oral saline packs", 1400]], peopleReached: 1400, notes: "350 families in six villages received kits, 220 of them more than 3 km from the main road. Each kit had rice, lentils, oil, water purification tablets and oral saline." } },
  { title: "Shyamnagar mangrove planting", type: "Plantation", district: "Satkhira", area: "Shyamnagar", lat: 22.3317, lng: 89.1036, inDays: -52, hour: 8, durationHours: 4, capacity: 25, joined: 25, organizer: 7, attendedRatio: 0.88, description: "Planting mangrove saplings on an eroded embankment at the edge of the Sundarbans, with families from the village who will look after them.", meetingPoint: "Munshiganj bazar", items: ["Boots or sandals", "Cap"], report: { items: [["Mangrove saplings planted", 1200]], peopleReached: 60, notes: "1,200 keora and baen saplings were planted along 600 metres of embankment. Twelve local families are paid a small amount to guard them for the first year." } },
];

const certificateCode = () => {
  const hex = randomBytes(6).toString("hex").toUpperCase();
  return `UTH-${hex.slice(0, 4)}-${hex.slice(4, 8)}-${hex.slice(8)}`;
};

function at(inDays: number, hour: number) {
  const dhaka = new Date(Date.now() + DHAKA_OFFSET + inDays * DAY);
  dhaka.setUTCHours(hour, 0, 0, 0);
  return new Date(dhaka.getTime() - DHAKA_OFFSET);
}

export async function findDemoUser(email: string, fallbackName: string): Promise<UserInfo | null> {
  const db = await getDb();
  const user = await db.collection("user").findOne({ email });
  return user ? { id: String(user._id), name: user.name ?? fallbackName, email, image: user.image ?? null } : null;
}

const LOCK_ID = "demo-refresh";
const LOCK_MINUTES = 5;

async function acquireLock() {
  const locks = (await getDb()).collection<{ _id: string; until: Date }>("locks");
  try {
    await locks.updateOne(
      { _id: LOCK_ID, until: { $lt: new Date() } },
      { $set: { until: new Date(Date.now() + LOCK_MINUTES * 60 * 1000) } },
      { upsert: true },
    );
    return true;
  } catch (error) {
    if ((error as { code?: number }).code === 11000) return false;
    throw error;
  }
}

async function releaseLock() {
  await (await getDb()).collection<{ _id: string }>("locks").deleteOne({ _id: LOCK_ID });
}

export async function refreshDemoData() {
  if (!(await acquireLock())) return { skipped: true, events: 0, signups: 0, demoAccounts: false };
  try {
    return await buildDemoData();
  } finally {
    await releaseLock();
  }
}

async function buildDemoData() {
  const demoOrganiser = await findDemoUser("demo.organiser@uthon.app", "Tanvir Ahmed");
  const demoVolunteer = await findDemoUser("demo.volunteer@uthon.app", "Nusrat Jahan");

  const { events, participants } = await collections();
  const oldIds = await events.distinct("_id", { seed: true } as object);

  const organiserFor = (o: Spec["organizer"]) => (o === "demo" ? (demoOrganiser ?? GROUPS[0]) : GROUPS[o]);
  const now = new Date();
  const eventDocs: EventDoc[] = [];
  const participantDocs: ParticipantDoc[] = [];

  const all = [...UPCOMING.map((s) => ({ ...s, past: false as const })), ...PAST.map((s) => ({ ...s, past: true as const }))];

  for (const [index, spec] of all.entries()) {
    const district = findDistrict(spec.district);
    if (!district) throw new Error(`Unknown district ${spec.district}`);

    const eventId = new ObjectId();
    const eventDate = spec.live ? liveStart() : at(spec.inDays, spec.hour);
    const going = Math.min(spec.joined, spec.capacity ?? spec.joined);
    const waitlisted = spec.capacity && spec.joined >= spec.capacity ? 3 : 0;
    const attendedCount = spec.past ? Math.round(going * spec.attendedRatio) : 0;

    const list: ParticipantDoc[] = [];
    const pool = [...VOLUNTEERS].sort(() => Math.random() - 0.5);
    const volunteerJoins = demoVolunteer && (spec.live || (spec.past ? index % 2 === 0 : [0, 1, 9, 12, 13, 23].includes(index)));

    const users = pool.slice(0, going + waitlisted);
    const demoIndex = volunteerJoins ? (spec.title.startsWith("Blanket distribution in Pallabi") ? going : 0) : -1;
    if (demoIndex >= 0 && demoIndex < users.length) users[demoIndex] = demoVolunteer!;

    for (const [i, user] of users.entries()) {
      const isDemo = i === demoIndex;
      const status = i < going ? "going" : "waitlisted";
      const attended = spec.past && status === "going" && (isDemo || i < attendedCount);
      const joinedAt = new Date(eventDate.getTime() - (10 - (i % 7)) * DAY);
      list.push({
        eventId,
        user,
        status,
        plan: { travel: ["Bus", "Rickshaw", "Walking", "CNG", "Motorbike"][i % 5], leaveAt: `${String(Math.max(spec.hour - 1, 0)).padStart(2, "0")}:30` },
        statusAt: joinedAt,
        confirmedAt: spec.inDays <= 2 && status === "going" && (spec.live || i % 6 !== 5) ? now : null,
        checkedInAt: attended ? new Date(eventDate.getTime() + 10 * 60 * 1000) : null,
        attended,
        certificateCode: attended ? certificateCode() : null,
        joinedAt,
        seed: true,
      } as ParticipantDoc);
    }

    const goingCount = list.filter((p) => p.status === "going").length;
    const attended = list.filter((p) => p.attended).length;
    const slug = slugify(spec.title);
    const reportPhotos = "report" in spec && spec.report ? [`${slug}-report-1`, `${slug}-report-2`].filter((key) => EVENT_PHOTOS[key]) : [];
    const report: EventDoc["report"] =
      "report" in spec && spec.report
        ? {
            itemsDistributed: spec.report.items.map(([item, quantity]) => ({ item, quantity })),
            peopleReached: spec.report.peopleReached,
            volunteersPresent: attended,
            notes: spec.report.notes,
            photos: reportPhotos.map(photoUrl),
            photoConsent: reportPhotos.length > 0,
            submittedAt: new Date(eventDate.getTime() + (spec.durationHours + 20) * HOUR),
          }
        : null;
    const photoCredits = [slug, ...reportPhotos]
      .filter((key) => EVENT_PHOTOS[key])
      .map((key) => ({ author: EVENT_PHOTOS[key].author, license: EVENT_PHOTOS[key].license, source: EVENT_PHOTOS[key].source }));

    eventDocs.push({
      _id: eventId,
      title: spec.title,
      description: spec.description,
      type: spec.type,
      customType: spec.customType ?? null,
      thumbnail: thumbnailFor(spec.type, slug),
      location: {
        division: district.division,
        district: district.name,
        area: spec.area,
        meetingPoint: spec.meetingPoint,
        geo: { type: "Point", coordinates: [spec.lng, spec.lat] },
      },
      eventDate,
      durationHours: spec.durationHours,
      capacity: spec.capacity,
      itemsToBring: spec.items,
      organizer: organiserFor(spec.organizer),
      counts: { going: goingCount, waitlisted: list.length - goingCount, attended },
      report,
      photoCredits,
      createdAt: new Date(eventDate.getTime() - 14 * DAY),
      updatedAt: now,
      seed: true,
      ...(spec.live ? { liveDemo: true } : {}),
    } as EventDoc);
    participantDocs.push(...list);
  }

  const newIds = eventDocs.map((event) => event._id!);
  if (participantDocs.length) await participants.insertMany(participantDocs);
  try {
    await events.insertMany(eventDocs);
  } catch (error) {
    await participants.deleteMany({ eventId: { $in: newIds } });
    throw error;
  }

  await events.deleteMany({ _id: { $in: oldIds } });
  await participants.deleteMany({ $or: [{ eventId: { $in: oldIds } }, { seed: true, eventId: { $nin: newIds } }] } as object);

  return {
    skipped: false,
    events: eventDocs.length,
    signups: participantDocs.length,
    demoAccounts: Boolean(demoOrganiser && demoVolunteer),
  };
}
