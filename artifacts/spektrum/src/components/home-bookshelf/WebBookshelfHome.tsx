import { useCallback, useEffect, useState } from "react";
import { Link } from "wouter";
import { motion } from "framer-motion";
import { BookOpen, ChevronRight, Clock3, Feather, Flame, Trophy } from "lucide-react";
import { useGetTrendingStories } from "@workspace/api-client-react";
import { GENRES, getDiscoverFeed, type Story } from "@/lib/firestore-service";
import { getBoostedStories, type BoostedStory } from "@/lib/monetization";
import { getWeeklyLeaderboard, type WeeklyLeaderboard as Board } from "@/lib/weekly-voting";
import { StatusBar } from "@/components/StatusBar";
import AudioBadge from "@/components/AudioBadge";
import { AppLayout } from "@/components/layout/AppLayout";
import { useLocale } from "@/contexts/LocaleContext";
import { translateGenre, formatLocale } from "@workspace/spektrum-i18n";

type TrendingItem = {
  storyId: string;
  title: string;
  authorName: string;
  genre: string;
  coverUrl?: string | null;
  commentCount?: number;
  engagementScore?: number;
};

function Cover({ src, title, className = "" }: { src?: string | null; title: string; className?: string }) {
  return (
    <div className={`book-cover ${className}`} aria-hidden="true">
      {src ? <img src={src} alt="" loading="lazy" /> : <span>{title.slice(0, 1)}</span>}
      <i />
    </div>
  );
}

function ShelfHeading({ eyebrow, title, icon, id }: { eyebrow: string; title: string; icon: React.ReactNode; id: string }) {
  return (
    <div className="shelf-heading">
      <div className="shelf-heading-mark">{icon}</div>
      <div><p>{eyebrow}</p><h2 id={id}>{title}</h2></div>
    </div>
  );
}

function WebBookCard({ story, label }: { story: BoostedStory | Story; label?: string }) {
  const { locale, t } = useLocale();
  const storyId = "id" in story ? story.id : "";
  return (
    <Link href={`/story/${storyId}`} className="shelf-book" aria-label={`${story.title} — ${story.authorName}, ${t("Hikâyeyi aç")}`}>
      <div className="shelf-book-cover">
        <AudioBadge storyId={storyId} />
        <Cover src={story.coverUrl} title={story.title} />
        {label && <span className="book-ribbon">{label}</span>}
      </div>
      <div className="shelf-book-copy">
        <span className="book-genre">{translateGenre(locale, story.genre)}</span>
        <h3>{story.title}</h3>
        <p>{story.authorName}</p>
      </div>
    </Link>
  );
}

function ShelfState({ loading, error, empty, retry }: { loading: boolean; error: boolean; empty: boolean; retry: () => void }) {
  const { t } = useLocale();
  if (loading) return <div className="shelf-loading" aria-label={t("Yükleniyor")}>{[0, 1, 2, 3].map(i => <div key={i} className="shelf-skeleton" />)}</div>;
  if (error) return <div className="shelf-message" role="alert"><BookOpen /><span>{t("Hikâyeler yüklenemedi.")}</span><button onClick={retry}>{t("Tekrar dene")}</button></div>;
  if (empty) return <div className="shelf-message"><BookOpen /><span>{t("Henüz yayınlanmış hikâye yok.")}</span><Link href="/discover">{t("Hikâyeleri keşfet")}</Link></div>;
  return null;
}

export default function WebBookshelfHome() {
  const { locale, t } = useLocale();
  const trendingQuery = useGetTrendingStories();
  const [newest, setNewest] = useState<Story[]>([]);
  const [newestLoading, setNewestLoading] = useState(true);
  const [newestError, setNewestError] = useState(false);
  const [featured, setFeatured] = useState<BoostedStory[]>([]);
  const [featuredLoading, setFeaturedLoading] = useState(true);
  const [featuredError, setFeaturedError] = useState(false);
  const [board, setBoard] = useState<Board | null>(null);
  const [boardLoading, setBoardLoading] = useState(true);
  const [boardError, setBoardError] = useState(false);

  const loadNewest = useCallback(async () => {
    setNewestLoading(true); setNewestError(false);
    try { setNewest(await getDiscoverFeed(locale)); } catch { setNewestError(true); }
    finally { setNewestLoading(false); }
  }, [locale]);
  const loadFeatured = useCallback(async () => {
    setFeaturedLoading(true); setFeaturedError(false);
    try { setFeatured((await getBoostedStories()).stories); } catch { setFeaturedError(true); }
    finally { setFeaturedLoading(false); }
  }, []);
  const loadBoard = useCallback(async () => {
    setBoardLoading(true); setBoardError(false);
    try { setBoard(await getWeeklyLeaderboard()); } catch { setBoardError(true); }
    finally { setBoardLoading(false); }
  }, []);
  useEffect(() => { void loadNewest(); }, [loadNewest]);
  useEffect(() => { void loadFeatured(); void loadBoard(); }, [loadFeatured, loadBoard]);

  const liveTrending = (trendingQuery.data ?? []) as TrendingItem[];
  const trending: TrendingItem[] = liveTrending.length ? liveTrending : [...newest]
    .sort((a, b) => ((b.readCount ?? 0) + (b.likeCount ?? 0) + (b.commentCount ?? 0)) - ((a.readCount ?? 0) + (a.likeCount ?? 0) + (a.commentCount ?? 0)))
    .map(story => ({ ...story, storyId: story.id }));
  const popularLoading = !trending.length && (trendingQuery.isLoading || newestLoading);
  const popularError = !trending.length && trendingQuery.isError && newestError;
  const weeklyEntries = (board?.entries ?? []).slice(0, 3);

  return (
    <AppLayout>
      <main className="bookshop-home">
        <div className="bookshop-topline">
          <span className="topline-brand">SPEKTRUM <i>·</i> {t("Türkçe hikâyelerin rafı")}</span>
          <Link href="/write" className="write-link"><Feather size={16} /> {t("Hikâyeni yaz")}</Link>
        </div>
        <StatusBar />

        <section className="bookshop-intro">
          <div className="intro-copy">
            <span className="intro-kicker">{t("Oku. Yaz. Birbirine rastla.")}</span>
            <h1>{t("Her hikâyenin bir yeri vardır.")}</h1>
            <p>{t("Raflarda seni bekleyen yeni sesler; sayfalarında okurunu bekleyen kendi hikâyen.")}</p>
            <Link href="/discover" className="intro-cta">{t("Raflara göz at")} <ChevronRight size={17} /></Link>
          </div>
          <div className="intro-art" aria-hidden="true">
            <div className="lamp-glow" />
            <div className="intro-books">
              {["spine-olive", "spine-rose", "spine-ink", "spine-oat", "spine-rust"].map((c, i) => <span key={c} className={c}><i>{["S", "P", "E", "K", "T"][i]}</i></span>)}
            </div>
            <div className="intro-shelf" />
            <small>{t("Bugün hangi dünyaya gidelim?")}</small>
          </div>
        </section>

        <section className="book-section featured-section" aria-labelledby="featured-heading">
          <ShelfHeading id="featured-heading" eyebrow={t("ÖNE ÇIKAN")} title={t("Vitrindeki hikâyeler")} icon={<BookOpen size={18} />} />
          {featuredLoading ? <div className="shelf-loading">{[0, 1, 2, 3, 4].map(i => <div key={i} className="shelf-skeleton tall" />)}</div>
            : featuredError ? <div className="shelf-message" role="alert"><span>{t("Öne çıkan hikâyeler yüklenemedi.")}</span><button onClick={() => void loadFeatured()}>{t("Tekrar dene")}</button></div>
              : featured.length ? <div className="bookshelf-row">{featured.map((story, i) => <motion.div key={story.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.045 }}><WebBookCard story={story} label={t("Vitrinde")} /></motion.div>)}</div>
                : <div className="shelf-message"><span>{t("Şu an vitrinde hikâye yok.")}</span><Link href="/discover">{t("Tüm hikâyeler")}</Link></div>}
          <div className="wood-ledge" />
        </section>

        <section className="book-section" aria-labelledby="popular-heading">
          <ShelfHeading id="popular-heading" eyebrow={t("OKURLARIN SEÇİMİ")} title={t("En çok konuşulanlar")} icon={<Flame size={18} />} />
          <ShelfState loading={popularLoading} error={popularError} empty={!popularLoading && !popularError && trending.length === 0} retry={() => { void trendingQuery.refetch(); void loadNewest(); }} />
          {trending.length > 0 && (
            <div className="bookshelf-row popular-row">{trending.slice(0, 8).map((story, i) => (
              <Link key={story.storyId} href={`/story/${story.storyId}`} className="shelf-book" aria-label={`${story.title} — ${story.authorName}, ${t("Hikâyeyi aç")}`}>
                <div className="shelf-book-cover"><AudioBadge storyId={story.storyId} /><Cover src={story.coverUrl} title={story.title} /><span className="popular-rank">0{i + 1}</span></div>
                <div className="shelf-book-copy"><span className="book-genre">{translateGenre(locale, story.genre)}</span><h3>{story.title}</h3><p>{story.authorName}</p></div>
              </Link>
            ))}</div>
          )}
          <div className="wood-ledge" />
        </section>

        <section className="book-section newest-section">
          <ShelfHeading id="newest-heading" eyebrow={t("TAM DA ŞİMDİ")} title={t("Yeni çıkanlar")} icon={<Clock3 size={18} />} />
          <ShelfState loading={newestLoading} error={newestError} empty={!newestLoading && !newestError && newest.length === 0} retry={() => void loadNewest()} />
          {!newestLoading && !newestError && newest.length > 0 && <div className="bookshelf-row">{newest.slice(0, 10).map(story => <WebBookCard key={story.id} story={story} label={t("Yeni")} />)}</div>}
          <div className="wood-ledge" />
        </section>

        <section className="weekly-shelf" aria-labelledby="weekly-title">
          <div className="weekly-heading"><div><span>{t("HAFTALIK OYLAMA")}</span><h2 id="weekly-title">{t("Bu haftanın ilk üçü")}</h2><p>{t("Okurların oylarıyla, bu haftanın en çok desteklenen hikâyeleri.")}</p></div><Trophy size={32} /></div>
          {boardLoading ? <div className="weekly-loading">{[1, 2, 3].map(n => <div key={n} />)}</div>
            : boardError ? <div className="weekly-state" role="alert"><span>{t("Haftalık liste yüklenemedi.")}</span><button onClick={() => void loadBoard()}>{t("Tekrar dene")}</button></div>
              : weeklyEntries.length === 0 ? <div className="weekly-state">{t("Bu hafta henüz oy verilmedi.")}</div>
                : <ol className="weekly-podium">{weeklyEntries.map(entry => <li key={entry.storyId} className={`podium-entry podium-${entry.rank}`}>
                  <Link href={`/story/${entry.storyId}`} aria-label={`${entry.rank}. ${entry.title}, ${entry.authorName}, ${entry.votes} ${t("oy")}`}>
                    <span className="podium-number">{entry.rank}</span><Cover src={entry.coverUrl} title={entry.title} className="podium-cover" />
                    <span className="podium-copy"><b>{entry.title}</b><small>{entry.authorName}</small><em>{entry.votes.toLocaleString(formatLocale(locale))} {t("oy")}</em></span>
                  </Link>
                </li>)}</ol>}
          {board && <p className="weekly-date">{t("Hafta:")} {new Date(board.startsAt).toLocaleDateString(formatLocale(locale), { day: "numeric", month: "long", timeZone: "Europe/Istanbul" })} — {new Date(board.endsAt).toLocaleDateString(formatLocale(locale), { day: "numeric", month: "long", timeZone: "Europe/Istanbul" })}</p>}
        </section>

        <section className="genre-shelf">
          <div className="genre-head"><div><span>{t("RAFLAR ARASINDA")}</span><h2>{t("Bugün ne okumak istersin?")}</h2></div><Link href="/discover">{t("Tümünü keşfet")} <ChevronRight size={15} /></Link></div>
          <div className="genre-list">{GENRES.map(genre => <Link key={genre} href={`/discover?genre=${encodeURIComponent(genre)}`}>{translateGenre(locale, genre)}<ChevronRight size={13} /></Link>)}</div>
        </section>
      </main>
      <style>{`
        .bookshop-home{background:#24160f!important;--ink:#f2dfb9!important;--muted:#c5aa7c!important;color:#f2dfb9!important;border-inline:12px ridge #69432a;box-shadow:inset 0 0 45px #100b08;min-height:100dvh}
        .bookshop-home .bookshop-topline{border-color:#795330}.bookshop-home .topline-brand,.bookshop-home .write-link{color:#e6bd72!important}
        .bookshop-home .bookshop-intro{display:block;min-height:0;margin:14px 0 18px;padding:10px 0;background:none;border:0;box-shadow:none}.bookshop-home .intro-art,.bookshop-home .intro-copy p,.bookshop-home .intro-kicker{display:none}.bookshop-home .intro-copy{display:flex;align-items:center;justify-content:space-between;gap:14px}.bookshop-home .intro-copy h1{font-size:clamp(23px,3vw,36px);margin:0;color:#f2dfb9}.bookshop-home .intro-cta{margin:0;background:#684628;color:#f8e1ad!important;flex-shrink:0}
        .bookshop-home .book-section,.bookshop-home .weekly-shelf{margin:18px 0 30px;padding:24px 22px 18px;border:1px solid #865630;border-top:7px ridge #80502c;background:radial-gradient(ellipse at 50% 0%,#c284333d,transparent 60%),repeating-linear-gradient(93deg,#352116 0px,#2e1c13 5px,#382218 10px,#302016 70px);box-shadow:inset 12px 0 19px #140c09a6,inset -12px 0 19px #140c09a6,inset 0 11px 18px #ffac3840,0 12px 14px #100905}
        .bookshop-home .book-section:before,.bookshop-home .weekly-shelf:before{content:"";display:block;height:3px;background:#ffd28a;box-shadow:0 4px 19px 5px #e9a03e70;margin:-20px 15% 22px;border-radius:50%}
        .bookshop-home .shelf-heading h2,.bookshop-home .weekly-heading h2,.bookshop-home .genre-head h2{color:#eac886;font-family:Georgia,serif}.bookshop-home .shelf-heading p,.bookshop-home .book-genre,.bookshop-home .weekly-heading>div>span,.bookshop-home .genre-head>div>span{color:#d8b270}.bookshop-home .shelf-heading-mark{background:#49301d;border-color:#977040;color:#f0c777}
        .bookshop-home .shelf-book{width:clamp(154px,18vw,205px)}.bookshop-home .shelf-book-cover,.bookshop-home .popular-row .shelf-book-cover{height:clamp(218px,25vw,285px);border:1px solid #be914a55;box-shadow:6px 9px 12px #100906bf}.bookshop-home .shelf-book-copy h3{color:#f1ddb7}.bookshop-home .shelf-book-copy p{color:#cbb18a}.bookshop-home .book-cover{background:linear-gradient(95deg,#251c19,#513c2b,#302219);color:#d8b875}
        .bookshop-home .wood-ledge{height:23px;margin:0 -22px -19px;background:repeating-linear-gradient(2deg,#674125 0px,#835332 3px,#57351f 5px,#75472b 8px);border-top:3px solid #bc8650;border-bottom:6px solid #321b10;box-shadow:0 10px 14px #110905,inset 0 3px 3px #e4ae6455}
        .bookshop-home .shelf-skeleton{background:linear-gradient(90deg,#392820,#57402a 10%,#32251b 16%,#493322);border:1px solid #b68c4844;box-shadow:4px 5px 9px #120a05;min-width:154px;height:230px}
        .bookshop-home .shelf-message,.bookshop-home .weekly-state{background:#2d1e15;border-color:#80613d;color:#d4bc96}.bookshop-home .shelf-message a,.bookshop-home .shelf-message button,.bookshop-home .weekly-state button{color:#f2cc83}
        .bookshop-home .weekly-heading p,.bookshop-home .weekly-date{color:#cbb18a}.bookshop-home .weekly-podium{gap:22px}.bookshop-home .podium-entry a{flex-direction:column;position:relative;background:none;border:0;padding:8px 0 18px;min-height:280px}.bookshop-home .podium-cover{width:145px;height:205px;box-shadow:5px 7px 10px #100905}.bookshop-home .podium-number{position:absolute;top:0;left:8%;z-index:2;background:#ae7c35}.bookshop-home .podium-copy{align-self:stretch;text-align:center;gap:6px}.bookshop-home .podium-copy b{color:#f2dfb9}.bookshop-home .podium-copy small,.bookshop-home .podium-copy em{color:#d6b882}.bookshop-home .weekly-date{border-top:12px ridge #80502c;padding-top:16px;margin-inline:-22px;padding-inline:22px}.bookshop-home .weekly-loading div{background:#3c2b20}.bookshop-home .genre-list a{background:#432b1d;border-color:#7f5c36;color:#e2c99f}.bookshop-home .genre-head>a{color:#e3bd78}
        .bookshop-home a:focus-visible,.bookshop-home button:focus-visible{outline:2px solid #ffd493;outline-offset:4px}
        @media(max-width:700px){.bookshop-home{border-inline-width:7px;padding-inline:12px!important}.bookshop-home .book-section,.bookshop-home .weekly-shelf{padding-inline:14px}.bookshop-home .wood-ledge{margin-inline:-14px}.bookshop-home .intro-copy h1{font-size:24px}.bookshop-home .intro-cta{font-size:10px;padding:10px}.bookshop-home .shelf-book{width:150px}.bookshop-home .shelf-book-cover,.bookshop-home .popular-row .shelf-book-cover{height:215px}.bookshop-home .weekly-podium{grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.bookshop-home .podium-cover{width:100%;height:130px}.bookshop-home .podium-entry a{min-height:215px}.bookshop-home .podium-number{left:0;width:24px;height:24px}.bookshop-home .podium-copy b{font-size:12px}.bookshop-home .weekly-date{margin-inline:-14px}.bookshop-home .weekly-heading h2{font-size:23px}}
      `}</style>
      <style>{`
        .bookshop-home{--paper:#f2eadc;--paper2:#e8ddca;--ink:#30291f;--muted:#796e5e;--wood:#65452f;--wood2:#8a6240;--gold:#b27b39;max-width:1240px;margin:auto;padding:22px clamp(16px,4vw,48px) 84px;color:var(--ink)}
        .bookshop-home a{color:inherit;text-decoration:none}.bookshop-topline{display:flex;justify-content:space-between;align-items:center;padding:4px 0 17px;border-bottom:1px solid #cfc0aa}.topline-brand{font-size:11px;letter-spacing:.16em;font-weight:700;color:#77644c}.topline-brand i{color:#b8803e;margin:0 7px}.write-link{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700;color:#79502a!important}
        .bookshop-intro{min-height:310px;margin:26px 0 34px;padding:clamp(24px,5vw,54px);display:grid;grid-template-columns:1.15fr .85fr;gap:28px;align-items:center;overflow:hidden;position:relative;border:1px solid #d4c2a7;border-radius:5px;background:radial-gradient(ellipse at 77% 45%,#f8e7bc 0%,transparent 35%),linear-gradient(110deg,#e9ddc9,#f2e9d9 53%,#ddc8a8);box-shadow:inset 0 0 38px #b7946225,0 12px 34px #57402a10}
        .intro-copy{position:relative;z-index:1}.intro-kicker,.weekly-heading>div>span,.genre-head>div>span{font-size:10px;letter-spacing:.2em;color:#a27641;font-weight:800}.intro-copy h1{font-family:Georgia,serif;font-weight:500;font-size:clamp(38px,5.2vw,68px);line-height:.98;letter-spacing:-.045em;margin:15px 0}.intro-copy p{font-family:Georgia,serif;color:#756754;font-size:16px;line-height:1.6;max-width:440px}.intro-cta{display:inline-flex;align-items:center;gap:12px;background:#59402c;color:#f7eddb!important;padding:12px 17px;margin-top:10px;font-size:12px;letter-spacing:.03em;transition:transform .2s,opacity .2s}.intro-cta:hover{transform:translateY(-2px);opacity:.9}
        .intro-art{height:225px;align-self:stretch;position:relative;display:flex;align-items:flex-end;justify-content:center;padding-bottom:31px}.lamp-glow{position:absolute;top:0;left:50%;width:200px;height:160px;transform:translateX(-50%);background:radial-gradient(ellipse,#f9dfa0aa,transparent 70%)}.intro-books{position:relative;display:flex;align-items:flex-end;gap:7px;height:152px}.intro-books span{height:142px;width:42px;border-radius:3px 3px 0 0;display:grid;place-items:center;box-shadow:inset 5px 0 5px #ffffff25,inset -4px 0 4px #1b120d4a,3px 3px 7px #34221845;border:1px solid #ffffff30}.intro-books span:nth-child(2),.intro-books span:nth-child(4){height:164px;width:49px}.intro-books i{color:#e6c98f;border:1px solid #e6c98f99;width:27px;height:27px;display:grid;place-items:center;font:italic 16px Georgia;border-radius:50%}.spine-olive{background:linear-gradient(90deg,#324334,#687245)}.spine-rose{background:linear-gradient(90deg,#552c32,#874944)}.spine-ink{background:linear-gradient(90deg,#273342,#425564)}.spine-oat{background:linear-gradient(90deg,#8a6d44,#b08a54)}.spine-rust{background:linear-gradient(90deg,#753f2c,#a8643e)}.intro-shelf{height:14px;position:absolute;bottom:15px;left:0;right:0;background:linear-gradient(#9a6c41,#65452f 45%,#47301f);box-shadow:0 7px 12px #3a281e35}.intro-art small{position:absolute;bottom:0;right:0;color:#876f4f;font:italic 12px Georgia}
        .book-section{margin:44px 0 58px;position:relative;padding:0 0 18px}.shelf-heading{display:flex;gap:12px;align-items:center;margin-bottom:19px}.shelf-heading-mark{width:36px;height:36px;border:1px solid #c6b18e;background:#e9dec9;display:grid;place-items:center;color:#936632}.shelf-heading p{font-size:9px;letter-spacing:.18em;color:#a07847;font-weight:800;margin:0 0 3px}.shelf-heading h2,.weekly-heading h2,.genre-head h2{font:500 clamp(23px,3vw,30px)/1.05 Georgia,serif;letter-spacing:-.025em;margin:0}
        .bookshelf-row{display:flex;gap:clamp(14px,2vw,26px);overflow-x:auto;padding:3px 2px 20px;scrollbar-width:thin;scrollbar-color:#b79b73 transparent}.bookshelf-row>div{flex:0 0 auto}.shelf-book{width:clamp(130px,15vw,174px);display:block;flex:0 0 auto;transition:transform .22s}.shelf-book:hover{transform:translateY(-5px)}.shelf-book-cover{height:clamp(182px,20vw,230px);position:relative;box-shadow:5px 8px 12px #3d2b1c28;overflow:hidden;background:#c9b99d}.book-cover{position:absolute;inset:0;background:linear-gradient(145deg,#6b5843,#c7a875);display:grid;place-items:center;color:#f5e7c5;font:italic 56px Georgia;overflow:hidden}.book-cover img{width:100%;height:100%;object-fit:cover}.book-cover:after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,#120e0c50,transparent 12%,transparent 88%,#120e0c25);pointer-events:none}.book-cover i{position:absolute;left:7px;top:0;bottom:0;width:5px;background:#f5e3b522;z-index:1}.book-ribbon{position:absolute;right:0;top:12px;background:#7a5935;color:#fff0d4;font-size:9px;letter-spacing:.05em;padding:5px 8px}.shelf-book-copy{padding:9px 2px}.book-genre{font-size:9px;color:#9c7140;letter-spacing:.09em;text-transform:uppercase}.shelf-book-copy h3{font:600 15px/1.23 Georgia,serif;margin:5px 0 4px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.shelf-book-copy p{font-size:11px;color:#827561;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.wood-ledge{height:12px;margin-top:-8px;background:linear-gradient(#a97b4d 0%,#805a38 38%,#66462f 70%,#4c3323);box-shadow:0 9px 12px #402d1b25;position:relative}.wood-ledge:after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,transparent,#e0bd8130 26%,transparent 56%,#34221619);mix-blend-mode:screen}.popular-row .shelf-book-cover{height:clamp(165px,18vw,205px)}.popular-rank{position:absolute;right:8px;top:8px;color:#fff1d4;font:italic 23px Georgia;text-shadow:0 1px 4px #000}
        .shelf-loading{display:flex;gap:18px;overflow:hidden;padding-bottom:10px}.shelf-skeleton{height:230px;min-width:150px;flex:1;background:linear-gradient(100deg,#e3d8c5 20%,#f0e7d8 42%,#e3d8c5 64%);background-size:200% 100%;animation:shelf-shimmer 1.4s ease-in-out infinite;border-radius:3px}.shelf-skeleton.tall{height:230px}.shelf-message{display:flex;align-items:center;gap:11px;padding:25px;border:1px dashed #c8b79b;color:#776b59;font-size:13px}.shelf-message svg{width:19px}.shelf-message button,.shelf-message a,.weekly-state button{border:0;background:none;color:#865b31;text-decoration:underline;cursor:pointer;font:inherit;margin-left:auto}
        .weekly-shelf{margin:62px 0;padding:clamp(22px,4vw,38px);background:#e6dac5;border:1px solid #cbb796;box-shadow:inset 0 0 28px #b79a6d20}.weekly-heading{display:flex;justify-content:space-between;align-items:center;color:#98703f;margin-bottom:23px}.weekly-heading h2{margin:7px 0 6px;color:#30291f}.weekly-heading p{font:13px Georgia;color:#786c59;margin:0}.weekly-podium{padding:0;margin:0;list-style:none;display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.podium-entry{min-width:0}.podium-entry a{display:flex;align-items:center;gap:12px;min-height:105px;padding:12px;background:#f3ebdd;border:1px solid #d1c1a6;transition:transform .2s}.podium-entry a:hover{transform:translateY(-3px)}.podium-number{width:29px;height:29px;display:grid;place-items:center;background:#80603c;color:#fff0cf;font:italic 16px Georgia;flex:none}.podium-1 .podium-number{background:#ac7b3c}.podium-cover{position:relative!important;width:49px;height:69px;flex:none}.podium-copy{min-width:0;display:flex;flex-direction:column;gap:4px}.podium-copy b{font:600 14px Georgia;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.podium-copy small{font-size:11px;color:#7d715f;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.podium-copy em{font-style:normal;color:#9a6d36;font-size:10px}.weekly-date{font-size:10px;color:#867963;margin:14px 0 0}.weekly-state{padding:20px;background:#f3ebdd;color:#776b59;font-size:13px}.weekly-state button{float:right}.weekly-loading{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}.weekly-loading div{height:100px;background:#f0e6d5;animation:shelf-shimmer 1.4s infinite}.genre-shelf{padding-top:4px}.genre-head{display:flex;justify-content:space-between;gap:16px;align-items:end;margin-bottom:17px}.genre-head>div>span{display:block;margin-bottom:7px}.genre-head>a{display:flex;align-items:center;gap:4px;color:#815a34;font-size:12px}.genre-list{display:flex;flex-wrap:wrap;gap:8px}.genre-list a{padding:10px 13px;background:#e9decc;border:1px solid #d4c4a9;font-size:12px;color:#63523b;display:flex;align-items:center;gap:10px;transition:background .18s}.genre-list a:hover{background:#ddc9a7}.bookshop-home .StatusBar{margin-bottom:4px}
        @keyframes shelf-shimmer{to{background-position:-200% 0}}@media(max-width:700px){.bookshop-home{padding:14px 16px 60px}.bookshop-intro{grid-template-columns:1fr;min-height:0;padding:27px 23px 19px;gap:8px;margin:18px 0 28px}.intro-copy h1{font-size:47px}.intro-copy p{font-size:14px}.intro-art{height:155px}.intro-books{height:110px}.intro-books span{height:100px;width:32px}.intro-books span:nth-child(2),.intro-books span:nth-child(4){height:119px;width:38px}.intro-books i{width:22px;height:22px;font-size:12px}.book-section{margin:33px 0 47px}.shelf-heading h2{font-size:25px}.shelf-book{width:133px}.shelf-book-cover,.popular-row .shelf-book-cover{height:184px}.shelf-loading .shelf-skeleton{min-width:132px;height:184px}.weekly-podium{grid-template-columns:1fr}.podium-entry a{min-height:90px}.podium-cover{width:43px;height:59px}.weekly-heading h2{font-size:24px}.weekly-loading{grid-template-columns:1fr}.weekly-loading div{height:76px}.genre-head{align-items:flex-start;flex-direction:column}.genre-head h2{font-size:25px}}
        @media(prefers-reduced-motion:reduce){.bookshop-home *{animation:none!important;scroll-behavior:auto!important;transition:none!important}}
      `}</style>
    </AppLayout>
  );
}
