# Clean Door — Project Roadmap

> **პრემიუმ B2C კონსიერჟ-სერვისი** — ნაგვის ყოველდღიური, კარიდან გატანა.
> **მუშაობის ფილოსოფია:** _Lazy but Robust_ — მინიმალური სირთულე, მაქსიმალური საიმედოობა. No over-engineering.

---

## 1. ტექნოლოგიური სტეკი (Tech Stack)

| ფენა | ტექნოლოგია |
| --- | --- |
| Framework | **Next.js 16** (App Router, Turbopack) |
| Language | **TypeScript** (strict) |
| Styling | **Tailwind CSS v4** |
| UI Kit | **Shadcn UI** (Zinc, CSS variables) |
| Auth | **Firebase Authentication** |
| Database | **Cloud Firestore** |
| Backend Logic | **Firebase Cloud Functions** (webhooks, Admin SDK) |
| Payments | **TBC Bank** — Tokenization / Recurring |

---

## 2. ეკოსისტემა — 3 დამოუკიდებელი პლატფორმა

ერთი კოდის ბაზა, სამი როლზე დაფუძნებული (role-based) გამოცდილება.

### 2.1. მომხმარებლის პორტალი (User Portal — PWA)
საბოლოო აბონენტისთვის. **Installable PWA**.

- **ჭკვიანი რეგისტრაცია** — მომხმარებელი ებმის კონკრეტულ **Building Entity**-ს (კორპუსი/მისამართი), რაც კურიერის მარშრუტების ოპტიმიზაციის საფუძველია.
- **ავტომატური სააბონენტო გადახდები** — TBC Bank **Tokenization** (ბარათის შენახვა და recurring ჩამოჭრა).
- **გადახდის ჭკვიანი აღდგენა (Dunning Automation)** — წარუმატებელი ჩამოჭრის შემთხვევაში ავტომატური ხელახალი ცდები + შეტყობინებები.
- **შვებულების რეჟიმი (Pause)** — მომხმარებელს შეუძლია დროებით შეაჩეროს სერვისი (მაგ. მოგზაურობისას) ბილინგის კორექციით.

### 2.2. კურიერის აპლიკაცია (Staff App)
**Mobile-first**. ველზე მომუშავე პერსონალისთვის.

- **ლოკაციების გეოგრაფიული დაჯგუფება (Clustering)** — pickup-ების დაჯგუფება მისამართის/კორპუსის მიხედვით, „ცარიელზე სიარულის“ (idle walking) მინიმიზაციისთვის.
- **შესრულების დასტური (Proof of Work)** — თითოეული pickup სრულდება ობიექტის **ფოტოს ატვირთვით** (`photoUrl`), როგორც შესრულების მტკიცებულება.
- **დღის რიგი (Queue)** — მიმდინარე დღის `pending` pickup-ების სია სტატუსით.

### 2.3. მენეჯერის პანელი (Admin Panel)
**Read-only CRM** + ანალიტიკა.

- მომხმარებლების და გამოწერების მართვა/მონიტორინგი (read-only).
- ლოკაციების ანალიტიკა — **Heatmaps** (მოთხოვნის სიმჭიდროვე გეოგრაფიულად).

---

## 3. მონაცემთა ბაზის სქემა (Firestore)

### `buildings/{id}`
| ველი | ტიპი | აღწერა |
| --- | --- | --- |
| `name` | `string` | კორპუსის სახელი (მაგ. „ჭავჭავაძის 37, კორპ. B") |
| `address` | `string` | კორპუსის მისამართი |
| `geo` | `{ lat: number, lng: number }` | კოორდინატები — clustering / heatmap |

> მართავს **მხოლოდ Admin**. მომხმარებელი რეგისტრაციისას ირჩევს კორპუსს — ეს კურიერის მარშრუტების დაჯგუფების საფუძველია.

### `users/{uid}`
| ველი | ტიპი | აღწერა |
| --- | --- | --- |
| `role` | `'user' \| 'courier' \| 'admin'` | წვდომის დონე |
| `name` | `string` | სახელი გვარი |
| `phone` | `string` | საკონტაქტო ნომერი |
| `email` | `string?` | ელფოსტა (Auth-იდან, CRM-ისთვის) |
| `buildingId` | `string` | ბმა `buildings/{id}`-თან (clustering anchor) |
| `address` | `string` | ერთეულის დეტალი (ბინა, სადარბაზო, სართული) |

### `subscriptions/{uid}`
| ველი | ტიპი | აღწერა |
| --- | --- | --- |
| `status` | `'active' \| 'past_due' \| 'paused' \| 'canceled'` | გამოწერის მდგომარეობა |
| `tbcRecurringId` | `string` | TBC-ის recurring/token იდენტიფიკატორი |
| `planId` | `string` | ტარიფის იდენტიფიკატორი |
| `paidMonths` | `number` | გადახდილი თვეების რაოდენობა |

> ⚠️ **კრიტიკული უსაფრთხოების წესი:** `subscriptions` კოლექციაში **ჩაწერა შეუძლია მხოლოდ Admin SDK-ს / Webhook-ს** (Cloud Functions). კლიენტს (browser) აქვს **მხოლოდ წაკითხვის (read-only)** უფლება. ეს აღსრულდება Firestore Security Rules-ით. ბილინგის ჭეშმარიტების წყარო (source of truth) არასდროსაა client-ის მხარეს.

### `pickups/{autoId}`
| ველი | ტიპი | აღწერა |
| --- | --- | --- |
| `userId` | `string` | აბონენტის uid |
| `buildingId` | `string` | ბმა `buildings/{id}`-თან (კურიერის clustering) |
| `addressSnapshot` | `string` | მისამართის სნეპშოტი შესრულების მომენტში (ისტორიულობისთვის) |
| `date` | `string` (ISO) | pickup-ის თარიღი |
| `status` | `'pending' \| 'done' \| 'failed'` | შესრულების სტატუსი |
| `photoUrl` | `string` | Proof of Work — ობიექტის ფოტო (Firebase Storage) |
| `completedAt` | `string?` (ISO) | გადაწყვეტის დრო (done/failed) — „გატანილია 09:14-ზე ✅" |
| `failReason` | `'no_bag' \| 'no_access' \| 'other'?` | ვერ-შესრულების მიზეზი |
| `note` | `string?` | კურიერის კომენტარი (user-სთვის ხილვადი) |

### `inventory/{uid}`
| ველი | ტიპი | აღწერა |
| --- | --- | --- |
| `bags` | `number` | დარჩენილი ბრენდირებული პარკები |
| `updatedAt` | `string` (ISO) | ბოლო ცვლილება |

> წერს მხოლოდ courier/admin (user-ს საკუთარი ბალანსის „გაზრდა" არ შეუძლია). გატანისას ავტომატურად აკლდება 1; admin ავსებს CRM-იდან.

### `notifications/{autoId}`
| ველი | ტიპი | აღწერა |
| --- | --- | --- |
| `userId` | `string` | ვისთვისაა შეტყობინება |
| `type` | `'pickup_done' \| 'pickup_failed' \| 'subscription'` | წყარო |
| `body` | `string` | ტექსტი (ქართულად) |
| `createdAt` | `string` (ISO) | დრო |
| `read` | `boolean` | წაკითხულია? |

> ქმნის courier/admin (pickup მოვლენები) და სერვერი (გამოწერის მოვლენები). user კითხულობს მხოლოდ საკუთარს და ცვლის მხოლოდ `read`-ს.

---

## 4. არქიტექტურული პრინციპები

1. **Server-authoritative billing** — ფინანსური მდგომარეობა იცვლება მხოლოდ სერვერზე (Cloud Functions / Webhooks), არასდროს კლიენტიდან.
2. **Role-based access** — ერთი აპლიკაცია, სამი UI, გამიჯნული Firestore Security Rules-ითა და `users.role`-ით.
3. **Snapshot over reference** — pickup ინახავს `addressSnapshot`-ს, რომ ისტორია არ დაზიანდეს მისამართის მომავალ ცვლილებაზე.
4. **Lazy but Robust** — ვამატებთ სირთულეს მხოლოდ მაშინ, როცა ის აუცილებელია.

### გადაწყვეტილებები (Decisions log)
- **Auth:** Email + პაროლი. Phone (SMS OTP) გადავდეთ მომავალ იტერაციაზე.
- **Onboarding:** რეგისტრაცია ქმნის მხოლოდ `users/{uid}`-ს. `subscriptions/{uid}` იქმნება მოგვიანებით, **მხოლოდ TBC webhook-ით** (გამოწერა ≠ რეგისტრაცია).
- **Buildings:** ცალკე კოლექცია (flat `address` string-ის ნაცვლად), clustering/heatmap-ისთვის.

---

## 5. განვითარების ფაზები

- [x] **Phase 1** — Roadmap & არქიტექტურა (ეს დოკუმენტი)
- [ ] **Phase 2** — პროექტის ინიციალიზაცია (Next.js + Shadcn + TypeScript ტიპები)
- [ ] **Phase 3** — Firebase კონფიგურაცია & Auth (role-based)
- [ ] **Phase 4** — მომხმარებლის პორტალი (რეგისტრაცია, გამოწერა, TBC)
- [ ] **Phase 5** — კურიერის აპლიკაცია (queue, clustering, proof of work)
- [ ] **Phase 6** — Admin პანელი (CRM, heatmaps)
