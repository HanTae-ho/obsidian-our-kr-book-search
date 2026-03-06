/*
KOREAN BOOK SEARCH PLUGIN - FOLDER FIX ULTIMATE VERSION (2026)
*/
const obsidian = require("obsidian");

// --- 헬퍼 함수: 제목 정제 ---
const titlePipeline = (title) => {
    if (!title) return "";
    return title.replace(/<[^>]*>?/gm, "").replace(/\(.*\)/gi, "").replace(/\[.*\]/gi, "").replace(":", "：").replace("?", "？").trim();
};

// --- 모달창 전용 정밀 텍스트 필터 ---
const parseModalField = (text) => {
    if (!text) return "";
    let cleaned = text.replace(/<\/?(strong|em|b|br|span|font|div|p|i)[^>]*>/gi, "");
    cleaned = cleaned.replace(/[<>]/g, "");
    cleaned = cleaned.replace(/(정보 더 보기|감추기|정보 더 보기\/감추기|더보기|접기|외 \d+명)/g, "");
    let parts = cleaned.split('|').map(v => v.trim()).filter(v => v.length > 0);
    parts = [...new Set(parts)]; 
    return parts.join(" | ").replace(/,/g, ", ").replace(/\s+/g, " ").replace(/^[ \t,./\n]+|[ \t,./\n]+$/g, "").trim();
};

// --- 본문용 저자 정보 정제 ---
const cleanAuthorInfo = (text) => {
    if (!text) return "정보 없음";
    let cleaned = text.replace(/(정보 더 보기|감추기|정보 더 보기\/감추기|더보기|접기|외 \d+명)/g, "").replace(/[<>]/g, "").trim();
    const parts = cleaned.split(/[,|\n\t/]+/).map(v => v.trim()).filter(v => v.length > 1);
    return [...new Set(parts)].join(", ");
};

// --- 가독성 개선 ---
const formatLongText = (text) => {
    if (!text) return "";
    return text.replace(/(<br>|<br\/>|<br \/>)/g, "\n").replace(/(<b>|<B>|<\/b>|<\/B>|\[|\]|\*|\#)/g, "").replace(/\n\s*\n\s*\n+/g, "\n\n").replace(/[ \t]+/g, " ").split("\n").map(line => line.trim()).filter(line => line.length > 0).join("\n\n");
};

// --- 딥 서치 엔진 ---
const deepFindVal = (obj, targetKeys) => {
    let result = "";
    const upperTargets = targetKeys.map(v => v.toUpperCase().replace(/_|[ ]/g, ""));
    const search = (current) => {
        if (result || !current || typeof current !== 'object') return;
        const keys = Object.keys(current);
        for (const key of keys) {
            const normalizedKey = key.toUpperCase().replace(/_|[ ]/g, "");
            if (upperTargets.includes(normalizedKey) && current[key] && String(current[key]).trim().length > 0) {
                result = String(current[key]);
                return;
            }
        }
        for (const key of keys) {
            if (current[key] && typeof current[key] === 'object') search(current[key]);
        }
    };
    search(obj);
    return result;
};

// --- 모달 하단 텍스트 지능형 추출기 ---
const getModalSubtext = (item, title) => {
    const auth = deepFindVal(item, ["AUTH_NM", "AUTH_NAME", "GOODS_AUTH_NM", "GOODS_AUTH_NAME", "AUTH_DISP_NM", "AUTHOR"]);
    const pub = deepFindVal(item, ["PUB_NM", "PUB_NAME", "GOODS_PUB_NM", "GOODS_PUB_NAME", "PUB_DISP_NM", "PUBLISHER"]);
    
    if (auth || pub) {
        const a = parseModalField(auth);
        const p = parseModalField(pub);
        if (a && p) return `${a} | ${p}`;
        if (a) return a;
        if (p) return p;
    }
    
    const info = deepFindVal(item, ["GOODS_INFO", "DISP_INFO", "ADD_INFO", "SEARCH_INFO", "AUTH_PUB_INFO"]);
    if (info) return parseModalField(info);

    let longest = "";
    const search = (current) => {
        if (!current || typeof current !== 'object') return;
        Object.values(current).forEach(val => {
            if (typeof val === 'string' && val.length > longest.length && val !== title && !val.match(/^[0-9]+$/) && !val.includes("http")) {
                longest = val;
            } else if (val && typeof val === 'object') {
                search(val);
            }
        });
    };
    search(item);
    return parseModalField(longest) || "정보 없음";
};

// --- 상세 정보 크롤링 ---
async function getBookInfoResult(bookUrl, settings) {
    try {
        const response = await obsidian.requestUrl({ url: `https://www.yes24.com${bookUrl}` });
        const parser = new DOMParser();
        const html = parser.parseFromString(response.text, "text/html");

        const tagArray = [settings.defaultTag].filter(Boolean);
        html.querySelectorAll("#infoset_goodsCate .infoSetCont_wrap dl:nth-child(1) dd ul li a").forEach((v) => {
            tagArray.push(v.textContent.replace(/(\s*)/g, ""));
        });
        const finalTags = [...new Set(tagArray)];

        const rawMain = html.querySelector("#yDetailTopWrap .gd_infoTop h2")?.textContent || "제목 없음";
        const mainTitle = titlePipeline(rawMain);
        
        const authEl = html.querySelector("#yDetailTopWrap .gd_infoTop .gd_pubArea .gd_auth");
        const authorWithRole = authEl ? cleanAuthorInfo(authEl.innerText) : "정보 없음";

        let isbn13 = "";
        html.querySelectorAll("#infoset_specific table tr").forEach(tr => {
            if (tr.textContent.includes("ISBN13")) {
                const td = tr.querySelector("td");
                if (td) isbn13 = td.textContent.trim();
            }
        });
        const pageRawEl = html.querySelector("#infoset_specific .infoSetCont_wrap table tr:nth-child(2) td");
        const page = pageRawEl ? (+pageRawEl.textContent.split(" ")[0].slice(0, -1) || 0) : 0;
        const pubDateEl = html.querySelector("#yDetailTopWrap .gd_infoTop .gd_pubArea .gd_date");
        const publishDate = pubDateEl ? pubDateEl.textContent.split(" ").map(v => v.slice(0, -1)).join("-") : "";
        const coverImg = html.querySelector(".gd_3dGrp .gd_img em img") || html.querySelector(".topColLft span em img");
        const coverUrl = coverImg ? coverImg.getAttribute("src") : "";

        const introduction = formatLongText(html.querySelector("#infoset_introduce .infoWrap_txt")?.innerText || html.querySelector("#infoset_introduce .infoSetCont_wrap")?.innerText);
        const indexText = formatLongText(html.querySelector("#infoset_toc .infoWrap_txt")?.innerText || html.querySelector("#infoset_toc .infoSetCont_wrap")?.innerText);

        const frontmatter = {};
        const now = new Date();
        const kstDate = new Date(now.getTime() + 3240 * 1e4).toISOString().split("T")[0];
        if (settings.toggleCreated) frontmatter.created = `${kstDate} ${now.toTimeString().split(" ")[0].slice(0, 5)}`;
        
        frontmatter.tag = finalTags;
        frontmatter.title = mainTitle;
        frontmatter.author = authorWithRole;
        frontmatter.category = finalTags[1] || "";
        frontmatter.isbn = isbn13;
        frontmatter.total_page = page;
        frontmatter.publish_date = publishDate;
        frontmatter.cover_url = coverUrl;
        
        if (settings.toggleStatus) frontmatter.status = settings.statusSetting;
        if (settings.toggleStartReadDate) frontmatter.start_read_date = kstDate;
        if (settings.toggleFinishReadDate) frontmatter.finish_read_date = kstDate;
        if (settings.toggleMyRate) frontmatter.my_rate = +settings.myRateSetting;
        if (settings.toggleBookNote) frontmatter.book_note = settings.bookNoteSetting;

        const mainContent = `---
${obsidian.stringifyYaml(frontmatter)}---
${settings.toggleTitle ? `# ${mainTitle}\n` : ""}
${coverUrl ? `![|300](${coverUrl})\n` : ""}
${settings.toggleIntroduction && introduction ? `## 책소개\n${introduction}\n` : ""}${settings.toggleIndex && indexText ? `## 목차\n${indexText}\n` : ""}`;

        return { ok: true, book: { title: mainTitle, main: mainContent } };
    } catch (err) { return { ok: false }; }
}

// --- 검색 모달 ---
class BookSearchModal extends obsidian.SuggestModal {
    constructor(app, plugin) {
        super(app);
        this.plugin = plugin;
        this.setPlaceholder("책 제목을 입력하세요...");
    }
    async getSuggestions(query) {
        if (query.length < 2) return [];
        try {
            const res = await obsidian.requestUrl({ url: "https://www.yes24.com/Product/searchapi/bulletsearch/goods?query=" + encodeURI(query) });
            const data = JSON.parse(res.text);
            return data.lstSearchKeywordResult || [];
        } catch (e) { return []; }
    }
    renderSuggestion(item, el) {
        const rawTitle = deepFindVal(item, ["GOODSNAME", "GOODSNM", "GOODS_NAME", "GOODS_NM", "KEYWORD", "TITLE", "GOODS_NM_INFO"]);
        const title = titlePipeline(rawTitle);
        const subtext = getModalSubtext(item, rawTitle);
        
        const container = el.createDiv();
        container.createEl("div", { text: title || "검색 결과", style: "font-weight: bold; font-size: 1.1em;" });
        container.createEl("small", { text: subtext, style: "color: var(--text-muted);" });
    }
    async onChooseSuggestion(item, evt) {
        new obsidian.Notice("도서 정보 가져오는 중...");
        const goodsNo = deepFindVal(item, ["GOODSNO", "GOODS_NO", "GOODSID", "GOODS_ID"]);
        const res = await getBookInfoResult(`/Product/Goods/${goodsNo}`, this.plugin.settings);
        
        if (res.ok) {
            const fileName = res.book.title.replace(/[\\/:*?"<>|]/g, ""); 
            
            // --- [강력 해결] 폴더 이름 공백 자동 제거 및 완벽 탐색 ---
            const rawPath = this.plugin.settings.saveLocation;
            let currentFolder = this.app.vault.getRoot();

            if (rawPath && rawPath.trim() !== "/" && rawPath.trim() !== "") {
                // 사용자가 "05. 도서관 /읽은 책" 처럼 입력해도 공백을 싹둑 잘라내어 완벽한 이름으로 매칭
                const folders = rawPath.split('/').map(f => f.trim()).filter(f => f.length > 0);
                
                for (const f of folders) {
                    let found = false;
                    const targetNFC = f.normalize('NFC').toLowerCase();

                    for (const child of currentFolder.children) {
                        if (child instanceof obsidian.TFolder && child.name.normalize('NFC').toLowerCase() === targetNFC) {
                            currentFolder = child;
                            found = true;
                            break;
                        }
                    }

                    if (!found) {
                        const newPath = currentFolder.path === '/' ? f : `${currentFolder.path}/${f}`;
                        try {
                            await this.app.vault.createFolder(newPath);
                            const created = this.app.vault.getAbstractFileByPath(newPath);
                            if (created) currentFolder = created;
                        } catch (e) {
                            console.error("폴더 생성 오류:", e);
                            const existing = this.app.vault.getAbstractFileByPath(newPath);
                            if (existing) currentFolder = existing;
                            else return new obsidian.Notice("폴더 생성에 실패했습니다. 경로를 확인해주세요.");
                        }
                    }
                }
            }

            const filePath = currentFolder.path === '/' ? `${fileName}.md` : `${currentFolder.path}/${fileName}.md`;

            try {
                const newFile = await this.app.vault.create(filePath, res.book.main);
                const leaf = this.app.workspace.getLeaf(evt.ctrlKey || evt.metaKey);
                await leaf.openFile(newFile);
                new obsidian.Notice(`새 노트 생성 완료: ${fileName}`);
            } catch (error) {
                new obsidian.Notice("이미 동일한 제목의 노트가 있어 해당 노트를 열었습니다.");
                const existingFile = this.app.vault.getAbstractFileByPath(filePath);
                if (existingFile) this.app.workspace.getLeaf().openFile(existingFile);
            }
        }
    }
}

// --- 플러그인 메인 ---
const DEFAULT_SETTINGS = {
    searchMode: "Filename", statusSetting: "🟢 완료", myRateSetting: "0", bookNoteSetting: "❌", defaultTag: "📚독서",
    saveLocation: "", 
    toggleTitle: true, toggleIntroduction: true, toggleIndex: true,
    toggleCreated: true, toggleStartReadDate: true, toggleFinishReadDate: true,
    toggleStatus: true, toggleMyRate: true, toggleBookNote: true
};

module.exports = class KrBookInfo extends obsidian.Plugin {
    async onload() {
        await this.loadSettings();
        this.addRibbonIcon("search", "Book Search Info", () => {
            if (this.settings.searchMode === "Modal") new BookSearchModal(this.app, this).open();
            else this.addBookInfoByFilename();
        });
        this.addCommand({
            id: "run-book-search", name: "Run Book Search",
            callback: () => {
                if (this.settings.searchMode === "Modal") new BookSearchModal(this.app, this).open();
                else this.addBookInfoByFilename();
            }
        });
        this.addSettingTab(new KrBookInfoSettingTab(this.app, this));
    }
    async addBookInfoByFilename() {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== "md") return;
        const baseName = file.basename.trim();
        
        if (!baseName || ["무제", "Untitled", "새 파일", "Untitled 1"].includes(baseName)) {
            new obsidian.Notice("파일명이 올바르지 않습니다.");
            return;
        }
        new obsidian.Notice("파일명으로 검색 중...");
        const resUrl = await obsidian.requestUrl({ url: "https://www.yes24.com/Product/searchapi/bulletsearch/goods?query=" + encodeURI(baseName) });
        const data = JSON.parse(resUrl.text);
        if (data.lstSearchKeywordResult?.length > 0) {
            const item = data.lstSearchKeywordResult[0];
            const goodsNo = deepFindVal(item, ["GOODSNO", "GOODS_NO", "GOODSID"]);
            const res = await getBookInfoResult(`/Product/Goods/${goodsNo}`, this.settings);
            if (res.ok) {
                const text = await this.app.vault.read(file);
                await this.app.vault.modify(file, res.book.main + "\n\n" + text);
                const newName = res.book.title.replace(/[\\/:*?"<>|]/g, "");
                const parentPath = file.parent.path === '/' ? '' : file.parent.path + '/';
                await this.app.fileManager.renameFile(file, `${parentPath}${newName}.md`);
                new obsidian.Notice("성공!");
            }
        }
    }
    async loadSettings() { this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData()); }
    async saveSettings() { await this.saveData(this.settings); }
};

// --- 설정 탭 ---
class KrBookInfoSettingTab extends obsidian.PluginSettingTab {
    constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }
    display() {
        const { containerEl } = this;
        containerEl.empty();
        
        containerEl.createEl("h2", { text: "책 정보 검색 설정" });
        
        new obsidian.Setting(containerEl).setName("Search Mode").addDropdown(d => d
            .addOption("Filename", "파일명 기반").addOption("Modal", "검색창")
            .setValue(this.plugin.settings.searchMode).onChange(async v => { this.plugin.settings.searchMode = v; await this.plugin.saveSettings(); }));
        
        containerEl.createEl("h3", { text: "저장 경로 설정" });
        new obsidian.Setting(containerEl)
            .setName("새 노트 저장 폴더")
            .setDesc("모달 검색으로 생성되는 새 노트의 저장 위치를 지정합니다. (예: 05. 도서관/읽은 책)")
            .addText(text => text
                .setPlaceholder("경로 입력 (비워두면 최상위 폴더)")
                .setValue(this.plugin.settings.saveLocation)
                .onChange(async (value) => {
                    this.plugin.settings.saveLocation = value;
                    await this.plugin.saveSettings();
                }));

        const createToggle = (name, prop) => {
            new obsidian.Setting(containerEl).setName(name).addToggle(t => t
                .setValue(this.plugin.settings[prop]).onChange(async v => { this.plugin.settings[prop] = v; await this.plugin.saveSettings(); }));
        };
        const createInput = (name, prop) => {
            new obsidian.Setting(containerEl).setName(name).addText(t => t
                .setValue(this.plugin.settings[prop]).onChange(async v => { this.plugin.settings[prop] = v; await this.plugin.saveSettings(); }));
        };
        
        containerEl.createEl("h3", { text: "기본값 설정" });
        createInput("Default Tag", "defaultTag");
        createInput("Status Value", "statusSetting");
        createInput("My Rate Value", "myRateSetting");
        createInput("Book Note Value", "bookNoteSetting");
        
        containerEl.createEl("h3", { text: "본문 및 속성 설정" });
        createToggle("주제목 표시", "toggleTitle");
        createToggle("책소개 표시", "toggleIntroduction");
        createToggle("목차 표시", "toggleIndex");
        createToggle("생성일(Created) 표시", "toggleCreated");
        createToggle("시작일(Start Read) 표시", "toggleStartReadDate");
        createToggle("종료일(Finish Read) 표시", "toggleFinishReadDate");
        createToggle("상태(Status) 표시", "toggleStatus");
        createToggle("평점(Rate) 표시", "toggleMyRate");
        createToggle("노트(Note) 표시", "toggleBookNote");
    }
}