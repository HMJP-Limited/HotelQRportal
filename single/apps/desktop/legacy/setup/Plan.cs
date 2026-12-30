using System;
using System.Collections.Generic;

// Keep the bootstrap independent of the .NET 4 and PowerShell components it installs.
internal sealed class Plan {
    public bool Servicing, Sha2, Compiler, Framework, Shell, Tls, Pending, Wmf3, TlsBlocked, Open;
    public void Validate(int bits, Version os, string kind) {
        if (bits != 64 || os.Major != 6 || os.Minor != 1 || os.Build < 7601 || kind != "WinNT")
            throw new InvalidOperationException("Requires Windows 7 Service Pack 1 x64. Use Standard on newer PCs.");
        if (Open) throw new InvalidOperationException("Sync work, finish printing and close POS in every Windows session first.");
        if (TlsBlocked) throw new InvalidOperationException("TLS 1.2 is disabled by configuration. Ask IT to review the Windows policy.");
        if (Wmf3 && !Shell) throw new InvalidOperationException("Windows Management Framework 3.0 (KB2506143) conflicts with 5.1. Ask IT to review it before continuing.");
    }
    public string[] Steps() {
        var steps = new List<string>();
        if (Pending) steps.Add("Restart to finish earlier Windows updates");
        if (!Servicing) steps.Add("Servicing stack (KB4490628)");
        if (!Sha2) steps.Add("SHA-2 signatures (KB4474419 v3)");
        if (!Compiler) steps.Add("Graphics compiler (KB4019990)");
        if (!Framework) steps.Add(".NET Framework 4.8");
        if (!Shell) steps.Add("PowerShell 5.1 (KB3191566)");
        if (!Tls) steps.Add("Enable TLS 1.2 for client connections");
        return steps.ToArray();
    }
    public const string Target = "1.0.0-rc.48.200-legacy";
    // Accept only known release families, with or without the Legacy suffix.
    // Compare canonical numeric revisions so the gate remains correct at RC48.100.
    static int Revision(string version) {
        var match = System.Text.RegularExpressions.Regex.Match(version ?? "",
            @"\A1\.0\.0-rc\.(?:[1-9]|[1-3][0-9]|4[0-7]|48(?:\.([1-9][0-9]*))?)(?:-legacy)?\z");
        if (!match.Success) return -1;
        if (!match.Groups[1].Success) return 0;
        int value;
        return Int32.TryParse(match.Groups[1].Value, out value) ? value : -1;
    }
    public static bool CanInstallOver(string version) {
        if (version == "") return true;
        int revision = Revision(version);
        return revision >= 0 && revision < Revision(Target);
    }
    public static bool NeedsRestart(int code, bool ready, bool requireBoot) {
        if (code == 3010 || code == 0x00240005) return true;
        if (code != 0 && code != 0x00240006 && code != unchecked((int)0x80240017))
            throw new InvalidOperationException("Installation returned 0x" + code.ToString("X8") + ". Check the Windows servicing logs.");
        if (code == 0 && requireBoot) return true;
        if (!ready) throw new InvalidOperationException("Windows did not apply the required package (0x" + code.ToString("X8") + "). Check Windows Update and restart before retrying.");
        return false;
    }
}
