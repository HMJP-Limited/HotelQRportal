using System;

class PlanTests {
    static int checks;
    static void Check(bool success) {
        if(!success)throw new Exception("Test failed at check "+(checks+1));
        checks++;
    }
    static void Reject(Action run) {
        try {run();} catch(InvalidOperationException) {checks++;return;}
        throw new Exception("Should have blocked at check "+(checks+1));
    }
    static void Main() {
        var os=new Version(6,1,7601);
        var fresh=new Plan();
        fresh.Validate(64,os,"WinNT");
        Reject(()=>fresh.Validate(32,os,"WinNT"));
        Reject(()=>fresh.Validate(64,new Version(6,1,7600),"WinNT"));
        Reject(()=>fresh.Validate(64,new Version(10,0,19045),"WinNT"));
        Reject(()=>fresh.Validate(64,os,"ServerNT"));
        Reject(()=>new Plan{Open=true}.Validate(64,os,"WinNT"));
        Reject(()=>new Plan{TlsBlocked=true}.Validate(64,os,"WinNT"));
        Reject(()=>new Plan{Wmf3=true}.Validate(64,os,"WinNT"));
        Check(fresh.Steps().Length==6 && fresh.Steps()[0].Contains("4490628") && fresh.Steps()[1].Contains("4474419"));
        fresh.Pending=true;
        Check(fresh.Steps()[0].StartsWith("Restart"));
        fresh.Pending=false;
        fresh.Servicing=fresh.Sha2=true;
        Check(fresh.Steps().Length==4 && fresh.Steps()[0].Contains("4019990"));
        fresh.Framework=true;
        Check(fresh.Steps().Length==3);
        fresh.Compiler=true;
        Check(fresh.Steps()[0].Contains("3191566"));
        fresh.Shell=fresh.Tls=true;
        Check(fresh.Steps().Length==0);
        Check(Plan.CanInstallOver(""));
        Check(Plan.CanInstallOver("1.0.0-rc.25"));
        Check(Plan.CanInstallOver("1.0.0-rc.26"));
        Check(Plan.CanInstallOver("1.0.0-rc.26-legacy"));
        Check(!Plan.CanInstallOver("1.0.0-rc.49-legacy"));
        int target=Int32.Parse(Plan.Target.Split('-')[1].Split('.')[2]);
        for(int i=1;i<=target+1;i++) {
            string release="1.0.0-rc.48."+i;
            Check(Plan.CanInstallOver(release)==(i<target));
            Check(Plan.CanInstallOver(release+"-legacy")== (i<target));
        }
        foreach(string v in new string[]{null,"0","01","-1","1.1","1x","2147483648","1\n"})
            Check(!Plan.CanInstallOver("1.0.0-rc.48."+v));
        Check(!Plan.CanInstallOver(null));
        Check(Plan.CanInstallOver("1.0.0-rc.48-legacy"));
        Check(Plan.CanInstallOver("1.0.0-rc.47-legacy"));
        Check(Plan.CanInstallOver("1.0.0-rc.44-legacy"));
        Check(Plan.CanInstallOver("1.0.0-rc.43-legacy"));
        Check(Plan.CanInstallOver("1.0.0-rc.42-legacy"));
        Check(Plan.CanInstallOver("1.0.0-rc.34-legacy"));
        Check(Plan.CanInstallOver("1.0.0-rc.33-legacy"));
        Check(Plan.CanInstallOver("1.0.0-rc.32-legacy"));
        Check(Plan.CanInstallOver("1.0.0-rc.27-legacy"));
        Check(Plan.CanInstallOver("1.0.0-rc.28-legacy"));
        Check(Plan.CanInstallOver("1.0.0-rc.30-legacy"));
        Check(!Plan.CanInstallOver("1.0.0"));
        Check(Plan.CanInstallOver("1.0.0-rc.31-legacy"));
        Check(!Plan.CanInstallOver("unknown"));
        Check(Plan.NeedsRestart(3010,false,false));
        Check(Plan.NeedsRestart(0x00240005,false,false));
        Check(Plan.NeedsRestart(0,true,true));
        Check(Plan.NeedsRestart(0,false,true));
        Check(!Plan.NeedsRestart(0,true,false));
        Reject(()=>Plan.NeedsRestart(0,false,false));
        foreach(int code in new int[]{0x00240006,unchecked((int)0x80240017)}) {
            Check(!Plan.NeedsRestart(code,true,true));
            Reject(()=>Plan.NeedsRestart(code,false,true));
        }
        Reject(()=>Plan.NeedsRestart(1603,true,false));
        Reject(()=>Plan.NeedsRestart(unchecked((int)0x80070005),false,true));
        Console.WriteLine(checks+" prerequisite plan checks passed.");
    }
}
