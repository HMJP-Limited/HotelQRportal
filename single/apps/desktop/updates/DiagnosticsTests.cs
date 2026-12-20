// Compile with Diagnostics.cs alone. No registry, real credentials, or live requests.
using System;
using System.IO;
using System.Net;
using System.Runtime.Serialization.Json;

public partial class Updater {
 static string home;
 static string Version(){return "1.0.0-rc.33";}
 static string Failure(Exception e){return "network";}
 static void Check(bool ok,string code){if(!ok)throw new InvalidDataException(code);}
 static string Hash(string path){throw new NotSupportedException();}
 static string Publisher="unused";
 static void Write(string s){throw new Exception(s);}
 static int attempts;
 static HttpWebRequest DeviceRequest(string suffix){
  Check(suffix=="/diagnostics","endpoint");
  attempts++;
  throw new WebException("offline");
 }
 static byte[] Encode<T>(T obj){
  using(var data=new MemoryStream()){
   new DataContractJsonSerializer(typeof(T)).WriteObject(data,obj);
   return data.ToArray();
  }
 }
 public static void Main(){
  home=Path.Combine(Path.GetTempPath(),"hotelqr-test-"+Guid.NewGuid().ToString("N"));
  Directory.CreateDirectory(home);
  try{
   BeginTrace();
   ErrorStep(new WebException("private detail",WebExceptionStatus.NameResolutionFailure));
   QueueTrace("failed");FlushTraces();
   Check(attempts==1&&TraceFiles().Length==1,"offline spool");
   var file=TraceFiles()[0];
   var text=File.ReadAllText(file.FullName);
   Check(!text.Contains("private detail")&&text.Contains("\"web\""),"redaction");
   File.SetLastWriteTimeUtc(file.FullName,DateTime.UtcNow.AddDays(-31));
   FlushTraces();
   Check(attempts==1&&TraceFiles().Length==0,"expiry");
   BeginTrace();
   for(int i=0;i<70;i++)Step("http",i);
   Check(steps.Count==64&&steps[0].value==6,"step limit");
   BeginTrace();
   for(int i=0;i<130;i++)QueueTrace("failed");
   Check(TraceFiles().Length==128,"queue limit");
   Console.WriteLine("PASS offline spool, redaction, expiry and queue bounds");
  }finally{Directory.Delete(home,true);}
 }
}
