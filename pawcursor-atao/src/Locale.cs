using System;
using System.Globalization;

sealed class Locale
{
    public static readonly string[] NativeNames = { "简体中文", "繁體中文", "English", "日本語", "한국어" };

    public string TrayText;
    public string StudioTitle, StageTitle, HotkeyHint;
    public string TabLook, TabActions, TabSettings;
    public string CoatSection, RandomCoat, SizeSection, VolumeSection, YarnLabel, LanguageSection;
    public string Pause, Resume, Quit, Mute, Timeout, RunningNote, PausedNote;
    public string[] Coats, Sizes, StudioActions, QuickChips;

    static readonly Locale[] All =
    {
        // 0: Simplified Chinese (zh-CN)
        new Locale
        {
            TrayText = "PawCursor · Alt+P 或单击打开面板，双击退出",
            StudioTitle = "PawCursor Studio",
            StageTitle = "实时互动舞台",
            HotkeyHint = "按 Alt+P 随时打开/隐藏面板；关闭窗口仅隐藏，小猫继续在桌面陪伴。",
            TabLook = "外观花色",
            TabActions = "动作预览",
            TabSettings = "音效与语言",
            CoatSection = "选择花色",
            RandomCoat = "随机换一只",
            SizeSection = "猫咪体型",
            VolumeSection = "音效音量",
            YarnLabel = "拖动鼠标时显示毛线球",
            LanguageSection = "界面语言",
            Pause = "暂停跟随",
            Resume = "继续跟随",
            Quit = "退出 PawCursor",
            Mute = "静音",
            Timeout = "启动超时",
            RunningNote = "正在桌面陪伴中",
            PausedNote = "已暂停桌面跟随",
            Coats = new[] { "黑猫", "橘猫", "白猫 · 灰色爱心", "三花", "美短 · 银虎斑", "狸花", "暹罗猫", "阿桃" },
            Sizes = new[] { "小号", "中号", "大号" },
            StudioActions = new[] { "洗脸", "踩奶", "依次三连拍", "喵一声", "左爪拍击", "右爪拍击", "双爪拍击", "团身翻滚", "开心转圈", "转晕跌倒", "睡觉打盹", "伸懒腰醒来" },
            QuickChips = new[] { "洗脸", "踩奶", "三连拍" }
        },
        // 1: Traditional Chinese (zh-TW)
        new Locale
        {
            TrayText = "PawCursor · Alt+P 或單擊打開面板，雙擊退出",
            StudioTitle = "PawCursor Studio",
            StageTitle = "即時互動舞台",
            HotkeyHint = "按 Alt+P 隨時打開/隱藏面板；關閉視窗僅隱藏，小貓繼續陪伴桌面。",
            TabLook = "外觀花色",
            TabActions = "動作預覽",
            TabSettings = "音效與語言",
            CoatSection = "選擇花色",
            RandomCoat = "隨機換一隻",
            SizeSection = "貓咪體型",
            VolumeSection = "音效音量",
            YarnLabel = "拖動滑鼠時顯示毛線球",
            LanguageSection = "介面語言",
            Pause = "暫停跟隨",
            Resume = "繼續跟隨",
            Quit = "退出 PawCursor",
            Mute = "靜音",
            Timeout = "啟動逾時",
            RunningNote = "正在桌面陪伴中",
            PausedNote = "已暫停桌面跟隨",
            Coats = new[] { "黑貓", "橘貓", "白貓 · 灰色愛心", "三花", "美短 · 銀虎斑", "狸花", "暹羅貓", "阿桃" },
            Sizes = new[] { "小號", "中號", "大號" },
            StudioActions = new[] { "洗臉", "踩奶", "依序三連拍", "喵一聲", "左爪拍擊", "右爪拍擊", "雙爪拍擊", "團身翻滾", "開心轉圈", "轉暈跌倒", "睡覺打盹", "伸懶腰醒來" },
            QuickChips = new[] { "洗臉", "踩奶", "三連拍" }
        },
        // 2: English (en)
        new Locale
        {
            TrayText = "PawCursor · Alt+P or click studio, double-click quit",
            StudioTitle = "PawCursor Studio",
            StageTitle = "Live Stage",
            HotkeyHint = "Press Alt+P anytime to toggle this window. Closing hides it while your kitten stays active.",
            TabLook = "Appearance",
            TabActions = "Actions",
            TabSettings = "Audio & Lang",
            CoatSection = "Choose Coat",
            RandomCoat = "Surprise Me",
            SizeSection = "Kitten Size",
            VolumeSection = "Sound Volume",
            YarnLabel = "Show yarn ball when dragging",
            LanguageSection = "Interface Language",
            Pause = "Pause",
            Resume = "Resume",
            Quit = "Quit PawCursor",
            Mute = "Mute",
            Timeout = "Startup timed out",
            RunningNote = "Active on desktop",
            PausedNote = "Paused on desktop",
            Coats = new[] { "Black Cat", "Orange Tabby", "White · Heart", "Calico", "Silver Tabby", "Mackerel Tabby", "Siamese", "A-Tao" },
            Sizes = new[] { "Small", "Medium", "Large" },
            StudioActions = new[] { "Wash Face", "Knead", "All 3 Swats", "Meow", "Left Swat", "Right Swat", "Both Swat", "Roll Over", "Happy Spin", "Dizzy Fall", "Take a Nap", "Stretch Wake" },
            QuickChips = new[] { "Wash", "Knead", "3 Swats" }
        },
        // 3: Japanese (ja)
        new Locale
        {
            TrayText = "PawCursor · Alt+P/クリックで設定、ダブルクリック終了",
            StudioTitle = "PawCursor Studio",
            StageTitle = "ライブステージ",
            HotkeyHint = "Alt+P でいつでも開閉できます。閉じても子猫はデスクトップに残ります。",
            TabLook = "毛色とサイズ",
            TabActions = "アクション",
            TabSettings = "音量と言語",
            CoatSection = "毛色を選ぶ",
            RandomCoat = "ランダム",
            SizeSection = "サイズ",
            VolumeSection = "効果音の音量",
            YarnLabel = "ドラッグ時に毛糸玉を表示",
            LanguageSection = "表示言語",
            Pause = "一時停止",
            Resume = "再開",
            Quit = "終了する",
            Mute = "ミュート",
            Timeout = "起動がタイムアウトしました",
            RunningNote = "デスクトップで稼働中",
            PausedNote = "一時停止中",
            Coats = new[] { "黒猫", "茶トラ", "白猫・ハート", "三毛猫", "シルバータビー", "キジトラ", "シャム猫", "アタオ" },
            Sizes = new[] { "小", "中", "大" },
            StudioActions = new[] { "顔洗い", "ふみふみ", "3種パンチ", "にゃー", "左パンチ", "右パンチ", "両手パンチ", "ごろりん", "ハッピー回転", "めまい転び", "おやすみ", "のび〜起床" },
            QuickChips = new[] { "顔洗い", "ふみ", "3連打" }
        },
        // 4: Korean (ko)
        new Locale
        {
            TrayText = "PawCursor · Alt+P 또는 클릭 패널, 더블클릭 종료",
            StudioTitle = "PawCursor Studio",
            StageTitle = "실시간 무대",
            HotkeyHint = "Alt+P 로 언제든 패널을 열 수 있습니다. 창을 닫아도 고양이는 계속 함께합니다.",
            TabLook = "외형 · 털색",
            TabActions = "동작 미리보기",
            TabSettings = "소리 · 언어",
            CoatSection = "털 색상 선택",
            RandomCoat = "랜덤 뽑기",
            SizeSection = "고양이 크기",
            VolumeSection = "효과음 음량",
            YarnLabel = "드래그 시 실타래 표시",
            LanguageSection = "인터페이스 언어",
            Pause = "일시정지",
            Resume = "다시 시작",
            Quit = "PawCursor 종료",
            Mute = "음소거",
            Timeout = "시작 시간 초과",
            RunningNote = "바탕화면에서 활동 중",
            PausedNote = "일시정지됨",
            Coats = new[] { "검은 고양이", "치즈 태비", "하얀 하트냥", "삼색 고양이", "실버 태비", "고등어 태비", "샴 고양이", "아타오" },
            Sizes = new[] { "작게", "보통", "크게" },
            StudioActions = new[] { "세수하기", "꾹꾹이", "3연타 시연", "야옹", "왼발 펀치", "오른발 펀치", "양발 펀치", "구르기", "신난 회전", "어질 꽈당", "낮잠 자기", "기지개 기상" },
            QuickChips = new[] { "세수", "꾹꾹이", "3연타" }
        }
    };

    public static int Count { get { return All.Length; } }

    public static Locale Get(int id)
    {
        return All[id >= 0 && id < All.Length ? id : 0];
    }

    public static int Detect()
    {
        CultureInfo ui = CultureInfo.CurrentUICulture;
        string name = ui.Name;
        string two = ui.TwoLetterISOLanguageName;
        if (String.Equals(two, "zh", StringComparison.OrdinalIgnoreCase))
        {
            if (name.IndexOf("Hant", StringComparison.OrdinalIgnoreCase) >= 0 ||
                name.IndexOf("TW", StringComparison.OrdinalIgnoreCase) >= 0 ||
                name.IndexOf("HK", StringComparison.OrdinalIgnoreCase) >= 0 ||
                name.IndexOf("MO", StringComparison.OrdinalIgnoreCase) >= 0)
                return 1;
            return 0;
        }
        if (String.Equals(two, "ja", StringComparison.OrdinalIgnoreCase)) return 3;
        if (String.Equals(two, "ko", StringComparison.OrdinalIgnoreCase)) return 4;
        return 2;
    }

    public static void VerifyAll(int coatCount, int actionCount)
    {
        for (int i = 0; i < All.Length; i++)
        {
            Locale loc = All[i];
            if (String.IsNullOrEmpty(loc.TrayText) || loc.TrayText.Length > 63)
                throw new InvalidOperationException("Invalid tray text for locale " + i);
            if (loc.Coats == null || loc.Coats.Length != coatCount)
                throw new InvalidOperationException("Coat label mismatch for locale " + i);
            if (loc.StudioActions == null || loc.StudioActions.Length != actionCount)
                throw new InvalidOperationException("Studio action mismatch for locale " + i);
            if (loc.Sizes == null || loc.Sizes.Length != 3)
                throw new InvalidOperationException("Size label mismatch for locale " + i);
        }
    }
}
