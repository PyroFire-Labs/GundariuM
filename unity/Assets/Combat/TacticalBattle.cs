using System;

namespace Gundarium.Combat
{
    public enum BattleAction
    {
        Primary, Secondary, Tertiary, Special, KineticShield, SystemsJam
    }

    public enum BattleWinner
    {
        Player, Enemy
    }

    public sealed class Weapon
    {
        public string Name { get; }
        public int Damage { get; }

        public Weapon(string name, int damage)
        {
            if (damage < 0) throw new ArgumentOutOfRangeException(nameof(damage));
            Name = name;
            Damage = damage;
        }
    }

    public sealed class BattleCard
    {
        private readonly Weapon[] weapons;

        public string Name { get; }
        public int MaxHp { get; }
        public string Armor { get; }

        public BattleCard(string name, int maxHp, string armor, Weapon primary,
            Weapon secondary, Weapon tertiary, Weapon special)
        {
            if (maxHp <= 0) throw new ArgumentOutOfRangeException(nameof(maxHp));
            Name = name;
            MaxHp = maxHp;
            Armor = armor;
            weapons = new[]
            {
                primary ?? throw new ArgumentNullException(nameof(primary)),
                secondary ?? throw new ArgumentNullException(nameof(secondary)),
                tertiary ?? throw new ArgumentNullException(nameof(tertiary)),
                special ?? throw new ArgumentNullException(nameof(special))
            };
        }

        public Weapon GetWeapon(BattleAction action) => weapons[(int)action];
    }

    public sealed class Combatant
    {
        public BattleCard Card { get; }
        public int Hp { get; internal set; }
        public int Charge { get; internal set; }
        public int ShieldTurns { get; internal set; }
        public int ShieldCooldown { get; internal set; }
        public int JamTurns { get; internal set; }

        internal Combatant(BattleCard card)
        {
            Card = card;
            Hp = card.MaxHp;
        }

        internal void BeginRound()
        {
            Charge++;
            if (ShieldCooldown > 0) ShieldCooldown--;
        }
    }

    public sealed class ActionResult
    {
        public Combatant Actor { get; }
        public Combatant Target { get; }
        public BattleAction Action { get; }
        public int Damage { get; internal set; }
        public int Recoil { get; internal set; }
        public bool Critical { get; internal set; }
        public bool Pierced { get; internal set; }
        public bool Shielded { get; internal set; }
        public bool JamExpired { get; internal set; }
        public bool ShieldExpired { get; internal set; }

        internal ActionResult(Combatant actor, Combatant target, BattleAction action)
        {
            Actor = actor;
            Target = target;
            Action = action;
        }
    }

    public sealed class TacticalBattle
    {
        public const int LimitBreakCharge = 8;
        public const int RoundLimit = 30;

        private readonly double jamAggression;
        private uint randomState;

        public Combatant Player { get; }
        public Combatant Enemy { get; }
        public int Round { get; private set; }
        public BattleWinner? Winner { get; private set; }

        public TacticalBattle(uint seed, BattleCard player, BattleCard enemy, double jamAggression = 0.3)
        {
            randomState = seed;
            this.jamAggression = jamAggression;
            Player = new Combatant(player ?? throw new ArgumentNullException(nameof(player)));
            Enemy = new Combatant(enemy ?? throw new ArgumentNullException(nameof(enemy)));
        }

        public bool CanPlay(BattleAction action)
        {
            if (Winner.HasValue) return false;
            switch (action)
            {
                case BattleAction.Primary:
                case BattleAction.Secondary:
                case BattleAction.Tertiary:
                case BattleAction.SystemsJam:
                    return true;
                case BattleAction.Special:
                    return Player.Charge + 1 >= LimitBreakCharge;
                case BattleAction.KineticShield:
                    return Player.ShieldTurns == 0 && Player.ShieldCooldown <= 1;
                default:
                    return false;
            }
        }

        public (ActionResult Player, ActionResult Enemy) Play(BattleAction action)
        {
            if (!CanPlay(action)) throw new InvalidOperationException("Action is unavailable.");

            Round++;
            Player.BeginRound();
            Enemy.BeginRound();

            ActionResult playerResult = Resolve(Player, Enemy, action, 0.1);
            if (FinishIfKnockedOut(Player, Enemy, BattleWinner.Player, BattleWinner.Enemy))
                return (playerResult, null);

            TickTargetEffects(playerResult);
            ActionResult enemyResult = Resolve(Enemy, Player, PickEnemyAction(), 0.05);
            if (!FinishIfKnockedOut(Enemy, Player, BattleWinner.Enemy, BattleWinner.Player))
            {
                TickTargetEffects(enemyResult);
                if (Round == RoundLimit)
                {
                    Winner = (long)Player.Hp * Enemy.Card.MaxHp >= (long)Enemy.Hp * Player.Card.MaxHp
                        ? BattleWinner.Player
                        : BattleWinner.Enemy;
                }
            }

            return (playerResult, enemyResult);
        }

        private bool FinishIfKnockedOut(Combatant actor, Combatant target,
            BattleWinner actorSide, BattleWinner targetSide)
        {
            // The fork checks the target first when melee recoil knocks out both sides.
            if (target.Hp == 0) Winner = actorSide;
            else if (actor.Hp == 0) Winner = targetSide;
            return Winner.HasValue;
        }

        private ActionResult Resolve(Combatant actor, Combatant target, BattleAction action, double critChance)
        {
            var result = new ActionResult(actor, target, action);
            switch (action)
            {
                case BattleAction.KineticShield:
                    actor.ShieldTurns = 2;
                    actor.Charge++;
                    return result;
                case BattleAction.SystemsJam:
                    target.JamTurns = 2;
                    actor.Charge++;
                    return result;
            }

            double armor = ArmorMultiplier(action, target.Card.Armor);
            result.Pierced = action == BattleAction.Tertiary && armor < 1;
            if (result.Pierced) armor = 1 - (1 - armor) / 2;

            double jam = actor.JamTurns > 0 ? 0.7 : 1;
            result.Critical = NextRandom() < critChance;
            double crit = result.Critical ? 1.6 : 1;
            result.Shielded = target.ShieldTurns > 0;
            double shield = result.Shielded ? 0.67 : 1;

            result.Damage = RoundDamage(actor.Card.GetWeapon(action).Damage * armor * jam * crit * shield);
            target.Hp = Math.Max(0, target.Hp - result.Damage);
            if (result.Damage >= target.Card.MaxHp * 0.1) target.Charge += 2;

            if (action == BattleAction.Secondary && NextRandom() < 0.4)
            {
                result.Recoil = RoundDamage(result.Damage * 0.2);
                actor.Hp = Math.Max(0, actor.Hp - result.Recoil);
            }

            if (action == BattleAction.Special) actor.Charge = 0;
            return result;
        }

        private static void TickTargetEffects(ActionResult result)
        {
            Combatant target = result.Target;
            if (target.JamTurns > 0) result.JamExpired = --target.JamTurns == 0;
            if (target.ShieldTurns > 0 && --target.ShieldTurns == 0)
            {
                result.ShieldExpired = true;
                target.ShieldCooldown = 2;
            }
        }

        private BattleAction PickEnemyAction()
        {
            double hpRatio = (double)Enemy.Hp / Enemy.Card.MaxHp;
            if (hpRatio < 0.25 && Enemy.ShieldTurns == 0 && Enemy.ShieldCooldown == 0)
                return BattleAction.KineticShield;
            if (Player.JamTurns == 0 && NextRandom() < jamAggression)
                return BattleAction.SystemsJam;
            if (Enemy.Charge >= LimitBreakCharge && hpRatio > 0.5)
                return BattleAction.Special;
            if (IsHeavyArmor(Player.Card.Armor) && NextRandom() < 0.4)
                return BattleAction.Tertiary;
            return (BattleAction)(int)(NextRandom() * 3);
        }

        private static bool IsHeavyArmor(string armor) =>
            armor == "I-Field" || armor == "Phase Shift" || armor == "Gundanium" ||
            armor == "GN Particle" || armor == "Luna Titanium";

        private static double ArmorMultiplier(BattleAction action, string armor)
        {
            bool melee = action == BattleAction.Secondary;
            switch (armor)
            {
                case "I-Field": return melee ? 1 : 0.45;
                case "Phase Shift": return melee ? 0.15 : 1;
                case "Gundanium": return 0.8;
                case "GN Particle": return melee ? 1 : 0.65;
                case "Luna Titanium": return melee ? 0.6 : 1;
                default: return 1;
            }
        }

        private static int RoundDamage(double damage)
        {
            // Match JavaScript Math.round for positive damage, including half values.
            double whole = Math.Floor(damage);
            double rounded = damage - whole >= 0.5 ? whole + 1 : whole;
            return (int)Math.Max(1, Math.Min(int.MaxValue, rounded));
        }

        private double NextRandom()
        {
            // Mulberry32 with the same unsigned 32-bit wraparound as the fork.
            unchecked
            {
                randomState += 0x6d2b79f5u;
                uint bits = (randomState ^ (randomState >> 15)) * (1u | randomState);
                bits = (bits + (bits ^ (bits >> 7)) * (61u | bits)) ^ bits;
                return (bits ^ (bits >> 14)) / 4294967296.0;
            }
        }
    }
}
