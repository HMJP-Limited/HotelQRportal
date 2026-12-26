using System;
using System.Diagnostics;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Security.Principal;
using System.Threading;
using Microsoft.Win32;

internal static class Setup {
    const string Title = "LadyLynx POS | RC48.82 Legacy setup";
    const string Components = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Component Based Servicing";
    const string TlsKey = @"SYSTEM\CurrentControlSet\Control\SecurityProviders\SCHANNEL\Protocols\TLS 1.2\Client";
    const string Uninstall = @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\HotelQRPOS";
    const string RunOnce = @"SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce";
    const string ResumeName = "HotelQRLegacySetup47";
    const string Target = "1.0.0-rc.48.82-legacy";
    const string UpdaterHash = "f2383a237f3052bd6cdac1d60bb5fe51d13ae773d8bca7f032c4a33e2ab805d4";
    static string folder, cache, log, lastRestart, task = "Initial checks";
    static readonly string self = Assembly.GetExecutingAssembly().Location;
    static readonly string system = Environment.SystemDirectory;
    static string win { get {return Directory.GetParent(system).FullName;} }
    static readonly string programs = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
    static readonly string shell = Path.Combine(system, @"WindowsPowerShell\v1.0\powershell.exe");
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern int MessageBox(IntPtr hwnd,string text,string title,uint flags);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool MoveFileEx(string from,string to,int flags);
    static bool Confirm(string msg) { return MessageBox(IntPtr.Zero,msg,Title,0x124)==6; }
    static void Check(bool ok,string msg) { if (!ok) throw new InvalidOperationException(msg); }
    static void Write(string msg) {
        Console.WriteLine(msg);
        if (log!=null) File.AppendAllText(log,DateTime.Now.ToString("s")+"  "+msg+Environment.NewLine);
    }
    static string Value(string key,string name) {
        using (RegistryKey k=Registry.LocalMachine.OpenSubKey(key)) return k==null ? "" : Convert.ToString(k.GetValue(name,""));
    }
    static int Number(string key,string name) {
        int n; return int.TryParse(Value(key,name),out n) ? n : -1;
    }
    static bool Exists(string key) { using(RegistryKey k=Registry.LocalMachine.OpenSubKey(key)) return k!=null; }
    static bool RebootPending() {
        return Exists(Components+@"\RebootPending") || Exists(@"SOFTWARE\Microsoft\Windows\CurrentVersion\WindowsUpdate\Auto Update\RebootRequired");
    }
    static bool Running() { return Process.GetProcessesByName("HotelQR POS").Length!=0; }
    static bool Package(string kb,Version minimum,bool superseded) {
        using(RegistryKey k=Registry.LocalMachine.OpenSubKey(Components+@"\Packages")) {
            Check(k!=null,"The Windows servicing registry is unavailable.");
            foreach(string s in k.GetSubKeyNames()) {
                if(!s.StartsWith("Package_for_KB"+kb+"~31bf3856ad364e35~amd64~~",StringComparison.OrdinalIgnoreCase)) continue;
                if(new Version(s.Substring(s.LastIndexOf('~')+1))<minimum) continue;
                int state=Number(Components+@"\Packages\"+s,"CurrentState");
                if(state==112 || (superseded && state==80)) return true;
            }
        }
        return false;
    }
    static bool Stack() {
        if(Package("4490628",new Version(6,1,1,2),true))return true;
        string versions=Path.Combine(win,@"servicing\Version");
        if(Directory.Exists(versions)) foreach(string dir in Directory.GetDirectories(versions,"6.1.*")) {
            Version v=new Version(Path.GetFileName(dir));
            if(v>=new Version(6,1,7601,24383))return true;
        }
        return false;
    }
    static bool Sha() { return Package("4474419",new Version(6,1,3,2),true); }
    static bool Compiler() {
        return File.Exists(Path.Combine(system,"D3DCompiler_47.dll")) && File.Exists(Path.Combine(win,@"SysWOW64\D3DCompiler_47.dll"));
    }
    static bool Framework() {
        const string key=@"SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full";
        return Number(key,"Install")==1 && Number(key,"Release")>=528040;
    }
    static bool PowerShell() {
        return File.Exists(shell) && Value(@"SOFTWARE\Microsoft\PowerShell\3\PowerShellEngine","PowerShellVersion").StartsWith("5.1",StringComparison.Ordinal);
    }
    static Plan Inspect() {
        var p=new Plan();
        p.Open=Running();
        p.Servicing=Stack();p.Sha2=Sha();p.Compiler=Compiler();p.Framework=Framework();p.Shell=PowerShell();
        p.Pending=RebootPending();
        p.Wmf3=Package("2506143",new Version(0,0),false);
        p.TlsBlocked=Number(TlsKey,"Enabled")==0;
        p.Tls=Number(TlsKey,"DisabledByDefault")==0;
        return p;
    }
    static int Run(string file,string args) {
        var info=new ProcessStartInfo(file,args);
        info.WorkingDirectory=folder;
        info.CreateNoWindow=true;
        info.UseShellExecute=false;
        using(Process proc=Process.Start(info)) {proc.WaitForExit();return proc.ExitCode;}
    }
    static string Hash(Stream source) {
        using(var sha=new SHA256CryptoServiceProvider()) return BitConverter.ToString(sha.ComputeHash(source)).Replace("-","").ToLowerInvariant();
    }
    static string Digest(string file) { using(var f=File.OpenRead(file))return Hash(f); }
    static void CheckResources() {
        foreach(var pair in Payload.Files) {
            using(Stream src=Assembly.GetExecutingAssembly().GetManifestResourceStream(pair.Key)) {
                Check(src!=null && Hash(src)==pair.Value,"Damaged setup package "+pair.Key+". Download setup again.");
            }
        }
    }
    static string Extract(string name) {
        string file=Path.Combine(folder,name);
        // A crash can leave an incomplete extraction. Never run or reuse it.
        if(File.Exists(file)) File.Delete(file);
        using(Stream src=Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        using(Stream dest=new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None)) {
            var buffer=new byte[131072]; int count;
            while((count=src.Read(buffer,0,buffer.Length))>0)dest.Write(buffer,0,count);
        }
        Check(Digest(file)==Payload.Files[name],"Verification failed for "+name);
        return file;
    }
    static void Trust(string name,StoreName store) {
        string file=Extract(name);
        try {
            var cert=new X509Certificate2(file);
            var target=new X509Store(store,StoreLocation.LocalMachine);
            target.Open(OpenFlags.ReadWrite|OpenFlags.OpenExistingOnly);
            try {
                if(!target.Certificates.Contains(cert)){target.Add(cert);Write("Installed "+cert.Subject);}
            } finally {target.Close();}
        } finally {File.Delete(file);}
    }
    static void SecureFolder(string path) {
        Directory.CreateDirectory(path);
        Check((File.GetAttributes(path)&FileAttributes.ReparsePoint)==0,"Setup folder must be a local directory.");
    }
    static int Restart(string reason) {
        Check(reason!=lastRestart,"Windows still reports the same restart after resuming. Finish pending Windows servicing before retrying setup.");
        Write("Restart required after "+reason);
        if(!string.Equals(cache,self,StringComparison.OrdinalIgnoreCase)) {
            if(File.Exists(cache))File.Delete(cache);
            File.Copy(self,cache,false);
            Check(Digest(cache)==Digest(self),"Failed to verify restart copy.");
        }
        File.WriteAllText(Path.Combine(folder,"restart.txt"),reason);
        using(RegistryKey k=Registry.LocalMachine.CreateSubKey(RunOnce))
            k.SetValue(ResumeName,"\""+cache+"\" /resume");
        if(Confirm(reason+" requires a restart. Save your work.\n\nRestart now? Choose No to restart later. Sign back in as an administrator and approve the prompt to continue."))
            Check(Run(Path.Combine(system,"shutdown.exe"),"/r /t 0")==0,"Please restart manually.");
        return 3010;
    }
    static bool Install(string name,string label,Func<bool> ready,bool boot) {
        if(ready())return false;
        task=label;Write("Installing "+label+". Please wait.");
        Check(!Running(),"Close POS before continuing.");
        Check(lastRestart!=label,"Windows did not finish installing "+label+". Check the servicing log before retrying.");
        string file=Extract(name);
        try {
            int code=name.EndsWith(".msu",StringComparison.Ordinal)
                ?Run(Path.Combine(system,"wusa.exe"),"\""+file+"\" /quiet /norestart")
                :Run(file,"/q /norestart");
            Write(label+" result 0x"+code.ToString("X8"));
            return Plan.NeedsRestart(code,ready(),boot)||RebootPending();
        } finally {File.Delete(file);}
    }
    static int PS(string script) {
        return Run(shell,"-NoLogo -NoProfile -NonInteractive -Command \"$ErrorActionPreference='Stop'; "+script+"\"");
    }
    static bool Match(string file,string hash) {
        return File.Exists(file) && Digest(file)==hash;
    }
    static bool CurrentFiles() {
        string pos=Path.Combine(programs,"HotelQR POS");
        return Value(Uninstall,"DisplayVersion")==Target &&
          Match(Path.Combine(pos,"HotelQR POS.exe"),"f7128195d2a3b1c8a9b01ac30835037b49e277989cfa85c38f3dcdb15a3a6bde") &&
          Match(Path.Combine(pos,@"resources\app.asar"),"a37f7be5af0d746abb5546bb7cde5cfd08ea27cf9a6307d7f7f5d44604e1b297") &&
          Match(Path.Combine(pos,@"resources\HotelQRRepair.exe"),"9112aca6d241ad11fc8d581c54d6c3e24548828e378b04fb78b16dd37210020e") &&
          Match(Path.Combine(pos,@"resources\HotelQRDevice.exe"),"1079f6605460d6ff39173ca114685846e43583587694926d48ecb9323ad75818");
    }
    static int Execute(bool resume) {
        Version os=Environment.OSVersion.Version;
        string kind=Value(@"SYSTEM\CurrentControlSet\Control\ProductOptions","ProductType");
        new Plan().Validate(IntPtr.Size*8,os,kind);
        Check(new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator),"Run setup as administrator.");
        Plan p=Inspect(); p.Validate(64,os,kind);
        folder=Path.Combine(programs,"HotelQR Legacy Setup RC48.82");
        cache=Path.Combine(folder,"Continue.exe");
        string version=Value(Uninstall,"DisplayVersion");
        Check(Plan.CanInstallOver(version),"A different or newer POS release is installed. Contact IT to avoid a downgrade.");
        Check(!resume || string.Equals(cache,self,StringComparison.OrdinalIgnoreCase),"Run the original setup file to resume.");
        long needed=(p.Framework?1L:5L)*1073741824;
        Check(new DriveInfo(Path.GetPathRoot(programs)).AvailableFreeSpace>needed &&
              new DriveInfo(Path.GetPathRoot(system)).AvailableFreeSpace>needed,"Free more space on the Windows and Program Files drives before starting setup.");
        task="Checking embedded files";Write(task);CheckResources();
        string marker=Path.Combine(folder,"restart.txt");
        if(resume) {
            Check(File.Exists(marker),"No pending setup. Start the original installer.");
            lastRestart=File.ReadAllText(marker);
        } else {
            string plan=string.Join("\n",p.Steps());
            if(!Confirm("Windows 7 SP1 x64   |   HotelQR RC48.82 Legacy\n\n"+(plan==""?"Prerequisites already installed.":plan)+
             "\n\nInstall missing components and POS for all users? You must have approval to accept the Microsoft licence terms and install certificates for HotelQR, Microsoft 2011, ISRG Root X1 USERTrust RSA and the two Sectigo timestamp intermediates on this PC.\n\nVerify the HotelQR CA SHA-256 with IT\n"+Payload.Files["HotelQR-CA.cer"]+
             "\n\nWindows 7 is out of support. Use a pilot till and close POS before continuing."))return 1602;
        }
        SecureFolder(folder);
        if(File.Exists(marker))File.Delete(marker);
        using(RegistryKey startup=Registry.LocalMachine.CreateSubKey(RunOnce))startup.DeleteValue(ResumeName,false);
        log=Path.Combine(folder,"setup.log");
        Write("RC48.82 Legacy setup "+(resume?"resumed":"started"));
        if(p.Pending)return Restart("An earlier Windows update");
        task="Certificate verification";
        Trust("ms2011.crt",StoreName.Root);
        if(Install("4490628.msu","Windows servicing stack",Stack,false))return Restart(task);
        if(Install("4474419.msu","SHA-2 support",Sha,true))return Restart(task);
        if(Install("4019990.msu","Graphics compiler",Compiler,false))return Restart(task);
        if(Install("net48.exe",".NET Framework 4.8",Framework,false))return Restart(task);
        if(Install("3191566.msu","Windows PowerShell 5.1",PowerShell,true))return Restart(task);
        task="TLS and certificate setup";
        if(!p.Tls) {
            using(RegistryKey k=Registry.LocalMachine.CreateSubKey(TlsKey))k.SetValue("DisabledByDefault",0,RegistryValueKind.DWord);
            Write("Enabled TLS 1.2 client support.");
        }
        Trust("ISRG_Root_X1.crt",StoreName.Root);
        Trust("USERTrust_RSA_Certification_Authority.crt",StoreName.Root);
        Trust("Sectigo-R46.crt",StoreName.CertificateAuthority);
        Trust("Sectigo-R41.crt",StoreName.CertificateAuthority);
        Trust("HotelQR-CA.cer",StoreName.Root);
        Trust("HotelQR-Publisher.cer",StoreName.TrustedPublisher);
        task="Verifying prerequisites";Write(task);
        Plan final=Inspect(); final.Validate(64,os,kind);
        Check(final.Steps().Length==0,"A required component is still missing. Review Windows Update.");
        task="Verifying POS installer";Write(task);
        string setup=Extract("Legacy.exe");
        try {
            Check(PS("if($PSVersionTable.PSVersion -lt [version]'5.1'){exit 2}; $s=Get-AuthenticodeSignature -LiteralPath '.\\Legacy.exe'; if($s.Status -ne 'Valid' -or !$s.TimeStamperCertificate -or [BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($s.SignerCertificate.RawData)).Replace('-','') -ne '"+Payload.Files["HotelQR-Publisher.cer"]+"'){exit 3}")==0,
             "Windows could not verify the hotel signature and timestamp. Check time, certificates and connectivity.");
            task="Installing LadyLynx POS";Write(task);
            string service=Path.Combine(programs,@"HotelQR Updates\HotelQRUpdates.exe");
            bool existing=Exists(@"SYSTEM\CurrentControlSet\Services\HotelQRUpdates");
            if(existing)Check(string.Equals(Value(@"SYSTEM\CurrentControlSet\Services\HotelQRUpdates","ImagePath").Trim('"'),service,StringComparison.OrdinalIgnoreCase),
                "The installed update service path is unexpected. Contact IT before repairing.");
            // An interactive repair replaces an existing service. /S deliberately retains it.
            bool repair=existing && (!File.Exists(service)||Digest(service)!=UpdaterHash);
            if(repair)MessageBox(IntPtr.Zero,"An earlier update service needs replacement. Complete the POS setup wizard to replace it.",Title,64);
            if(!repair && existing && CurrentFiles() && PS("if((Get-Service HotelQRUpdates).Status -ne 'Running'){exit 1}")==0)
                Write("Verified existing installation.");
            else Check(!Running() && Run(setup,repair?"":"/S")==0,"POS setup did not complete.");
            Check(CurrentFiles() && Match(service,UpdaterHash) &&
                  PS("if((Get-Service HotelQRUpdates).Status -ne 'Running'){exit 1}")==0,"The POS update service needs attention.");
        } finally {File.Delete(setup);}
        using(RegistryKey k=Registry.LocalMachine.CreateSubKey(RunOnce))k.DeleteValue(ResumeName,false);
        if(File.Exists(cache)) {
            if(resume)MoveFileEx(cache,null,4);
            else File.Delete(cache);
        }
        task="Checking the secure update connection";
        bool online=PS("[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; $r=Invoke-WebRequest -UseBasicParsing -TimeoutSec 15 -MaximumRedirection 0 -Uri 'https://updates.ternopildew.com/health'; if($r.StatusCode -ne 200){exit 1}")==0;
        string status=online?"Secure update connection verified.":"Update connectivity unverified. Check network, time, TLS and trusted roots before use.";
        Write("Installed. "+status);
        MessageBox(IntPtr.Zero,"LadyLynx POS RC48.82 Legacy installed for all users.\n\n"+status+"\n\nOpen POS as a normal user. Confirm terminal approval and test receipt printing.",Title,online?64u:48u);
        return 0;
    }
    public static int Main(string[] args) {
        try {
            if(args.Length==1 && args[0]=="/verify") { CheckResources(); Console.WriteLine("All embedded SHA-256 checks passed.");return 0; }
            if(Environment.OSVersion.Platform!=PlatformID.Win32NT) {Console.WriteLine("Only Windows can install this package."); return 1150;}
            using(var mutex=new Mutex(false,@"Global\HotelQRLegacyPrerequisites32")) {
                Check(mutex.WaitOne(0,false),"Another setup is running.");
                try{return Execute(args.Length==1 && args[0]=="/resume");}
                finally{mutex.ReleaseMutex();}
            }
        } catch(Exception e) {
            string msg=task+"\n"+e.Message;
            try {Write(msg);}catch{}
            if(args.Length==1 && args[0]=="/verify")return 1;
            MessageBox(IntPtr.Zero,msg+(log==null?"":"\n\nSetup log: "+log)+"\nRun setup again after resolving the issue.",Title,16);
            return 1603;
        }
    }
}
