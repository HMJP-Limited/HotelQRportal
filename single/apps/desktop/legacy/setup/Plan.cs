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
    public static bool CanInstallOver(string version) {
        return version=="" || System.Text.RegularExpressions.Regex.IsMatch(version,@"\A1\.0\.0-rc\.(?:[1-9]|1\d|2[0-9]|30|31|32|32|33|34|35|36|37|38|39|40|41|42|43|44|45|46|47|48(?:\.(?:[1-9]|10|11|12|13|14|15|16|17|18|19|20|21|22|23|24|25|26|27|28|29|30|31|32|33|34|35|36|37|38|39|40|41|42|43|44|45|46|47|48|49|50|51|52|53|54|55|56|57|58|59|60|61|62|63|64|65|66|67|68|69|70|71|72|73|74|75|76|77|78|79|80|81))?)(?:-legacy)?\z");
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
