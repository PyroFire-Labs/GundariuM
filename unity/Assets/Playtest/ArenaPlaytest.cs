using System;
using Gundarium.Combat;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace Gundarium.Playtest
{
    public sealed class ArenaPlaytest : MonoBehaviour
    {
        private static readonly Color Background = new Color32(13, 20, 30, 255);
        private static readonly Color Surface = new Color32(27, 40, 57, 255);
        private static readonly Color Ink = new Color32(240, 246, 251, 255);
        private static readonly Color Accent = new Color32(130, 225, 238, 255);
        private static readonly Color Opponent = new Color32(255, 198, 117, 255);

        private readonly Button[] actions = new Button[6];
        private readonly Text[] actionLabels = new Text[6];
        private TacticalBattle battle;
        private Font font;
        private RectTransform screen;
        private Rect safeArea;
        private Vector2Int screenSize;
        private Text round;
        private Text playerStatus;
        private Text enemyStatus;
        private Image playerHealth;
        private Image enemyHealth;
        private Text log;
        private Button restart;

        private void Awake()
        {
            font = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");

            var cameraObject = new GameObject("Arena Camera", typeof(Camera));
            cameraObject.transform.SetParent(transform, false);
            Camera camera = cameraObject.GetComponent<Camera>();
            camera.clearFlags = CameraClearFlags.SolidColor;
            camera.backgroundColor = Background;
            camera.cullingMask = 0;

            var canvasObject = new GameObject("Arena UI", typeof(RectTransform), typeof(Canvas),
                typeof(CanvasScaler), typeof(GraphicRaycaster));
            canvasObject.transform.SetParent(transform, false);
            canvasObject.GetComponent<Canvas>().renderMode = RenderMode.ScreenSpaceOverlay;
            var scaler = canvasObject.GetComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(600, 960);
            scaler.matchWidthOrHeight = 0.5f;

            var eventSystem = new GameObject("Arena Event System", typeof(EventSystem), typeof(StandaloneInputModule));
            eventSystem.transform.SetParent(transform, false);

            RectTransform canvas = canvasObject.GetComponent<RectTransform>();
            Panel(canvas, "Background", Vector2.zero, Vector2.one, Background);
            screen = Region(canvas, "Arena content", Vector2.zero, Vector2.one);
            UpdateSafeArea();

            Label(screen, "Title", "GUNDARIUM", 42, Accent, TextAnchor.MiddleLeft, 0.07f, 0.87f, 0.93f, 0.96f);
            round = Label(screen, "Round", "", 23, Ink, TextAnchor.MiddleLeft, 0.07f, 0.81f, 0.93f, 0.87f);
            (playerStatus, playerHealth) = BuildStatus(screen, "Player", 0.64f, 0.79f, Accent);
            (enemyStatus, enemyHealth) = BuildStatus(screen, "Enemy", 0.47f, 0.62f, Opponent);

            RectTransform report = Panel(screen, "Combat report", new Vector2(0.07f, 0.32f),
                new Vector2(0.93f, 0.45f), Surface);
            log = Label(report, "Last turn", "", 20, Ink, TextAnchor.MiddleLeft, 0.05f, 0.08f, 0.95f, 0.92f);

            for (int index = 0; index < actions.Length; index++)
            {
                var action = (BattleAction)index;
                float left = index % 2 == 0 ? 0.07f : 0.51f;
                float bottom = 0.232f - index / 2 * 0.075f;
                actions[index] = MakeButton(screen, action.ToString(), left, bottom, left + 0.42f,
                    bottom + 0.064f, () => TakeTurn(action), out actionLabels[index]);
            }

            restart = MakeButton(screen, "Restart battle", 0.31f, 0.021f, 0.69f, 0.075f,
                StartBattle, out Text restartLabel);
            restartLabel.text = "Restart battle";
            StartBattle();
        }

        private void Update() => UpdateSafeArea();

        private void UpdateSafeArea()
        {
            Rect area = Screen.safeArea;
            var size = new Vector2Int(Screen.width, Screen.height);
            if (size.x <= 0 || size.y <= 0 || area.width <= 0 || area.height <= 0) return;
            if (area == safeArea && size == screenSize) return;

            safeArea = area;
            screenSize = size;
            screen.anchorMin = new Vector2(area.xMin / size.x, area.yMin / size.y);
            screen.anchorMax = new Vector2(area.xMax / size.x, area.yMax / size.y);
        }

        private void StartBattle()
        {
            var player = new BattleCard("Vanguard", 500, "Luna Titanium", new Weapon("Pulse Rifle", 80),
                new Weapon("Arc Blade", 120), new Weapon("Scatter Rockets", 60), new Weapon("Nova Burst", 200));
            var enemy = new BattleCard("Sentinel", 620, "I-Field", new Weapon("Ion Cannon", 65),
                new Weapon("Shock Axe", 95), new Weapon("Flare Pods", 55), new Weapon("Core Surge", 150));

            battle = new TacticalBattle(42, player, enemy);
            log.text = "Choose a weapon or a tactical action.";
            Refresh();
        }

        private void TakeTurn(BattleAction action)
        {
            if (!battle.CanPlay(action)) return;
            var result = battle.Play(action);
            log.text = Describe(result.Player);
            if (result.Enemy != null) log.text += "\n" + Describe(result.Enemy);
            Refresh();
        }

        private void Refresh()
        {
            round.text = battle.Winner switch
            {
                BattleWinner.Player => $"VICTORY  /  ROUND {battle.Round}",
                BattleWinner.Enemy => $"DEFEAT  /  ROUND {battle.Round}",
                _ => $"ROUND {battle.Round + 1}  /  {TacticalBattle.RoundLimit}"
            };
            UpdateStatus(battle.Player, playerStatus, playerHealth);
            UpdateStatus(battle.Enemy, enemyStatus, enemyHealth);

            int nextCharge = Math.Min(battle.Player.Charge + (battle.Winner.HasValue ? 0 : 1),
                TacticalBattle.LimitBreakCharge);
            for (int index = 0; index < actions.Length; index++)
            {
                var action = (BattleAction)index;
                actions[index].interactable = battle.CanPlay(action);
                actionLabels[index].text = action switch
                {
                    BattleAction.KineticShield => "Kinetic Shield\nReduce incoming damage",
                    BattleAction.SystemsJam => "Systems Jam\nReduce enemy damage",
                    BattleAction.Special => $"Limit Break\n{nextCharge}/{TacticalBattle.LimitBreakCharge} charge",
                    BattleAction.Secondary => battle.Player.Card.GetWeapon(action).Name + "\nMelee / recoil risk",
                    BattleAction.Tertiary => battle.Player.Card.GetWeapon(action).Name + "\nArmor piercing",
                    _ => battle.Player.Card.GetWeapon(action).Name + "\nRanged attack"
                };
            }

            restart.interactable = battle.Round > 0;
        }

        private static void UpdateStatus(Combatant unit, Text label, Image hp)
        {
            hp.fillAmount = (float)unit.Hp / unit.Card.MaxHp;
            string effects = "";
            if (unit.ShieldTurns > 0) effects += $"  /  Shield {unit.ShieldTurns}";
            if (unit.JamTurns > 0) effects += $"  /  Jammed {unit.JamTurns}";
            label.text = $"{unit.Card.Name}   {unit.Hp}/{unit.Card.MaxHp} HP\n{unit.Card.Armor}{effects}";
        }

        private static string Describe(ActionResult result)
        {
            string actor = result.Actor.Card.Name;
            string target = result.Target.Card.Name;
            string message = result.Action switch
            {
                BattleAction.KineticShield => $"{actor} raised a shield.",
                BattleAction.SystemsJam => $"{actor} jammed {target}.",
                _ => $"{actor} dealt {result.Damage} damage with {result.Actor.Card.GetWeapon(result.Action).Name}."
            };
            if (result.Critical) message += " Critical hit.";
            if (result.Pierced) message += " Armor pierced.";
            if (result.Shielded) message += " Shield absorbed damage.";
            if (result.Recoil > 0) message += $" {result.Recoil} recoil.";
            if (result.ShieldExpired) message += $" {target}'s shield expired.";
            if (result.JamExpired) message += $" {target}'s jam cleared.";
            return message;
        }

        private (Text, Image) BuildStatus(RectTransform parent, string name, float yMin, float yMax, Color tint)
        {
            RectTransform card = Panel(parent, name, new Vector2(0.07f, yMin),
                new Vector2(0.93f, yMax), Surface);
            Text label = Label(card, name + " status", "", 28, tint, TextAnchor.MiddleLeft,
                0.05f, 0.26f, 0.95f, 0.94f);
            RectTransform track = Panel(card, "HP track", new Vector2(0.05f, 0.12f),
                new Vector2(0.95f, 0.23f), Background);
            Image fill = Panel(track, "HP", Vector2.zero, Vector2.one, tint).GetComponent<Image>();
            fill.sprite = Sprite.Create(Texture2D.whiteTexture, new Rect(0, 0, Texture2D.whiteTexture.width,
                Texture2D.whiteTexture.height), new Vector2(0.5f, 0.5f));
            fill.type = Image.Type.Filled;
            fill.fillMethod = Image.FillMethod.Horizontal;
            return (label, fill);
        }

        private Button MakeButton(RectTransform parent, string name, float left, float bottom,
            float right, float top, UnityEngine.Events.UnityAction handler, out Text label)
        {
            RectTransform area = Panel(parent, name, new Vector2(left, bottom), new Vector2(right, top), Surface);
            Image surface = area.GetComponent<Image>();
            surface.raycastTarget = true;
            Button button = area.gameObject.AddComponent<Button>();
            button.targetGraphic = surface;
            ColorBlock colors = button.colors;
            colors.pressedColor = Accent;
            colors.disabledColor = new Color32(145, 153, 168, 255);
            button.colors = colors;
            button.onClick.AddListener(handler);
            label = Label(area, name + " label", "", 22, Ink, TextAnchor.MiddleCenter,
                0.05f, 0.04f, 0.95f, 0.96f);
            return button;
        }

        private Text Label(RectTransform parent, string name, string value, int size, Color tint,
            TextAnchor alignment, float left, float bottom, float right, float top)
        {
            RectTransform area = Region(parent, name, new Vector2(left, bottom), new Vector2(right, top));
            Text text = area.gameObject.AddComponent<Text>();
            text.font = font;
            text.text = value;
            text.fontSize = size;
            text.color = tint;
            text.alignment = alignment;
            text.resizeTextForBestFit = true;
            text.resizeTextMinSize = 9;
            text.resizeTextMaxSize = size;
            text.raycastTarget = false;
            return text;
        }

        private static RectTransform Panel(RectTransform parent, string name, Vector2 min, Vector2 max, Color tint)
        {
            RectTransform area = Region(parent, name, min, max);
            Image image = area.gameObject.AddComponent<Image>();
            image.color = tint;
            image.raycastTarget = false;
            return area;
        }

        private static RectTransform Region(RectTransform parent, string name, Vector2 min, Vector2 max)
        {
            var area = new GameObject(name, typeof(RectTransform)).GetComponent<RectTransform>();
            area.SetParent(parent, false);
            area.anchorMin = min;
            area.anchorMax = max;
            area.offsetMin = Vector2.zero;
            area.offsetMax = Vector2.zero;
            return area;
        }
    }
}
