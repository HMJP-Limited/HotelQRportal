package com.hotelqr.staffnative

import android.annotation.SuppressLint
import android.app.Activity
import android.app.ActivityManager
import android.app.AlertDialog
import android.app.PendingIntent
import android.bluetooth.BluetoothManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.hardware.usb.*
import android.net.Uri
import android.os.Bundle
import android.os.CancellationSignal
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintDocumentInfo
import android.print.PrintManager
import java.io.FileInputStream
import android.os.Build
import android.os.ParcelFileDescriptor
import android.provider.Settings
import android.util.Base64
import android.widget.EditText
import android.widget.Toast
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import java.io.File
import java.net.InetSocketAddress
import java.net.Socket
import java.util.UUID
import java.util.concurrent.Executors

class HotelPackage: ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext):List<NativeModule> = listOf(HotelPrinter(context))
  override fun createViewManagers(context: ReactApplicationContext):List<ViewManager<*,*>> = emptyList()
}

@SuppressLint("MissingPermission")
class HotelPrinter(private val ctx:ReactApplicationContext): ReactContextBaseJavaModule(ctx) {
  override fun getName() = "HotelPrinter"
  private val prefs = ctx.getSharedPreferences("staff.printers",Context.MODE_PRIVATE)
  private val worker = Executors.newSingleThreadExecutor()
  private val usb get() = ctx.getSystemService(UsbManager::class.java)
  private val bluetooth get() = ctx.getSystemService(BluetoothManager::class.java)?.adapter
  private val address get() = prefs.getString("address","") ?: ""
  private val width get() = prefs.getInt("width",384)
  private fun toast(text:String) = UiThreadUtil.runOnUiThread { Toast.makeText(ctx,text,Toast.LENGTH_LONG).show() }

  @ReactMethod fun kiosk() {UiThreadUtil.runOnUiThread {
    val a = ctx.currentActivity ?: return@runOnUiThread
    runCatching {
      if (a.getSystemService(ActivityManager::class.java)?.lockTaskModeState == ActivityManager.LOCK_TASK_MODE_NONE)
        a.startLockTask() else a.stopLockTask()
    }.onFailure { toast("Enable app pinning or contact the device administrator.") }
  }

  }
  @ReactMethod fun settings() {UiThreadUtil.runOnUiThread {
    val a = ctx.currentActivity ?: return@runOnUiThread
    val entries = mutableListOf<Pair<String,()->Unit>>()
    entries.add("System print dialog" to { prefs.edit().clear().apply() })
    entries.add("Network printer · enter IP address" to {
      val input = EditText(a).apply { hint="192.168.1.50:9100"; setSingleLine() }
      AlertDialog.Builder(a).setTitle("Local ESC/POS printer").setView(input)
        .setPositiveButton("Continue") { _,_ ->
          val text = input.text.toString().trim()
          val ip = text.substringBefore(':').split('.').mapNotNull{ it.toIntOrNull() }
          val port = text.substringAfter(':',"9100").toIntOrNull()
          if(ip.size==4 && port!=null && port in 1..65535 && ip.all{it in 0..255} &&
            (ip[0]==10 || (ip[0]==192 && ip[1]==168) || (ip[0]==172 && ip[1] in 16..31)))
            choose(a,"lan:"+ip.joinToString(".")+":"+port)
          else toast("Enter a private IPv4 address and printer port.")
        }.setNegativeButton("Cancel",null).show()
      Unit
    })
    val requiresPermission = Build.VERSION.SDK_INT>=31 && ctx.checkSelfPermission("android.permission.BLUETOOTH_CONNECT")!=0
    if(requiresPermission) entries.add("Allow Bluetooth, then reopen this list" to {
      a.requestPermissions(arrayOf("android.permission.BLUETOOTH_CONNECT"),831)
    }) else {
      runCatching { bluetooth?.bondedDevices?.forEach { b ->
        entries.add("Bluetooth · ${b.name} · ${b.address}" to { choose(a,"bt:"+b.address) })
      }}
    }
    entries.add("Pair a Bluetooth printer" to { a.startActivity(Intent(Settings.ACTION_BLUETOOTH_SETTINGS)) })
    usb?.let { usb -> usb.deviceList.values.forEach { d ->
      if(interfaceFor(d)!=null) entries.add("USB · ${d.productName ?: d.deviceName}" to {
        if(usb.hasPermission(d)) choose(a,usbId(d)) else {
          val intent=PendingIntent.getBroadcast(a,832,Intent(ctx.packageName+".USB").setPackage(ctx.packageName),PendingIntent.FLAG_IMMUTABLE)
          usb.requestPermission(d,intent)
          toast("Approve the printer and select it again.")
        }
      })
    }
    }
    if(address.isNotEmpty()){
      entries.add("Print test ticket" to { worker.execute {
        runCatching{ connect{send->send("\u001b@HotelQR Staff\nPrinter test\n\n\n".toByteArray())} }
          .onSuccess{toast("Test sent")}.onFailure{toast("Check the printer connection")}
      }; Unit })
      entries.add((if(prefs.getBoolean("silent",false)) "Ask before printing" else "Enable silent printing") to {
        prefs.edit().putBoolean("silent",!prefs.getBoolean("silent",false)).apply()
      })
    }
    AlertDialog.Builder(a).setTitle("Printer · "+address.ifEmpty{"System"})
      .setItems(entries.map{it.first}.toTypedArray()){_,i->runCatching{entries[i].second()}.onFailure{toast("Device unavailable")}}
      .setNegativeButton("Close",null).show()
    Unit
  }

  }
  private fun choose(a:Activity,to:String){
    AlertDialog.Builder(a).setTitle("ESC/POS raster width")
      .setItems(arrayOf("58 mm · 384 dots","76 mm · 512 dots","80 mm · 576 dots")){_,i->
        prefs.edit().putString("address",to).putInt("width",listOf(384,512,576)[i]).putBoolean("silent",false).apply()
        toast("Printer saved. Print a test from Printer settings.")
      }.show()
  }
  private fun usbId(d:UsbDevice)="usb:${d.vendorId}:${d.productId}"
  private fun interfaceFor(d:UsbDevice)=(0 until d.interfaceCount).map{d.getInterface(it)}.firstOrNull{it.interfaceClass==UsbConstants.USB_CLASS_PRINTER}
  private fun connect(job:((ByteArray)->Unit)->Unit){
    val target=address
    when(target.substringBefore(':')){
      "lan" -> Socket().use{sock->
        sock.connect(InetSocketAddress(target.split(':')[1],target.substringAfterLast(':').toInt()),4500)
        val out=sock.getOutputStream();job{out.write(it)};out.flush()
      }
      "bt" -> {
        val b=requireNotNull(bluetooth).getRemoteDevice(target.substringAfter(':'))
        b.createRfcommSocketToServiceRecord(UUID.fromString("00001101-0000-1000-8000-00805f9b34fb")).use{sock->
          sock.connect();val out=sock.outputStream;job{out.write(it)};out.flush()
        }
      }
      "usb" -> {
        val usb=requireNotNull(usb)
        val d=usb.deviceList.values.single{usbId(it)==target}
        val iface=requireNotNull(interfaceFor(d))
        val ep=(0 until iface.endpointCount).map{iface.getEndpoint(it)}.first{it.type==UsbConstants.USB_ENDPOINT_XFER_BULK && it.direction==UsbConstants.USB_DIR_OUT}
        val connection=requireNotNull(usb.openDevice(d))
        try{
          check(connection.claimInterface(iface,true))
          job{bytes->
            var pos=0
            while(pos<bytes.size){
              val sent=connection.bulkTransfer(ep,bytes,pos,minOf(8192,bytes.size-pos),5000)
              check(sent>0);pos+=sent
            }
          }
        }finally{connection.releaseInterface(iface);connection.close()}
      }
      else -> error("No printer")
    }
  }

  // Android may request the PDF repeatedly after print() returns. Open it before
  // resolving the JS promise so the caller can safely unlink its private file.
  @ReactMethod fun systemPrint(uri: String, promise: Promise) {
    val source = try {
      val parsed = Uri.parse(uri)
      require(parsed.scheme == "file")
      val file = File(requireNotNull(parsed.path)).canonicalFile
      require(file.startsWith(ctx.cacheDir.canonicalFile) && file.isFile)
      FileInputStream(file)
    } catch (e: Exception) {
      promise.reject("PRINT_FILE", "Unable to open the PDF. Download it again.", e)
      return
    }
    UiThreadUtil.runOnUiThread {
      try {
        val activity = requireNotNull(ctx.currentActivity)
        check(!activity.isFinishing && !activity.isDestroyed)
        val printer = requireNotNull(activity.getSystemService(PrintManager::class.java))
        val attributes = PrintAttributes.Builder().setMinMargins(PrintAttributes.Margins.NO_MARGINS).build()
        checkNotNull(printer.print("HotelQR", PdfJob(source), attributes))
      } catch (e: Exception) {
        runCatching { source.close() }
        promise.reject("PRINT_UNAVAILABLE", "Cannot open Android printing. Enable a print service or use Share PDF.", e)
        return@runOnUiThread
      }
      promise.resolve(null)
    }
  }

  private class PdfJob(private val source: FileInputStream) : PrintDocumentAdapter() {
    override fun onLayout(
      old: PrintAttributes?, new: PrintAttributes?, signal: CancellationSignal,
      result: LayoutResultCallback, extras: Bundle?
    ) {
      if (signal.isCanceled) result.onLayoutCancelled()
      else result.onLayoutFinished(
        PrintDocumentInfo.Builder("HotelQR.pdf").setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).build(),
        old != new
      )
    }

    override fun onWrite(
      pages: Array<out PageRange>, destination: ParcelFileDescriptor,
      signal: CancellationSignal, result: WriteResultCallback
    ) {
      // Only the Android write callback owns completion here. The React Native
      // promise was settled when the preview opened, including on cancellation.
      Thread({
        val copied = runCatching {
          ParcelFileDescriptor.AutoCloseOutputStream(destination).use { output ->
            synchronized(source) {
              source.channel.position(0)
              val buffer = ByteArray(32 * 1024)
              while (!signal.isCanceled) {
                val count = source.read(buffer)
                if (count < 0) break
                output.write(buffer, 0, count)
              }
            }
          }
        }
        when {
          signal.isCanceled -> result.onWriteCancelled()
          copied.isFailure -> result.onWriteFailed("Unable to print the PDF. Please retry.")
          else -> result.onWriteFinished(arrayOf(PageRange.ALL_PAGES))
        }
      }, "HotelQR-PDF").start()
    }

    override fun onFinish() {
      runCatching { source.close() }
      super.onFinish()
    }
  }

  @ReactMethod fun direct(pdf:String,promise:Promise){
    if(address.isEmpty()){promise.resolve(false);return}
    val run=Runnable{worker.execute{
      try{
        val temp=File.createTempFile("receipt",".pdf",ctx.cacheDir)
        try{
          temp.writeBytes(Base64.decode(pdf.substringAfter(','),Base64.DEFAULT))
          PdfRenderer(ParcelFileDescriptor.open(temp,ParcelFileDescriptor.MODE_READ_ONLY)).use{doc->
            val w=width
            connect{write->
              write(byteArrayOf(27,64))
              for(i in 0 until doc.pageCount) doc.openPage(i).use{page->
                val h=(page.height.toLong()*w/page.width).toInt().coerceAtLeast(1)
                require(h<=30000)
                val bmp=Bitmap.createBitmap(w,h,Bitmap.Config.ARGB_8888)
                try{
                  bmp.eraseColor(Color.WHITE)
                  page.render(bmp,null,null,PdfRenderer.Page.RENDER_MODE_FOR_PRINT)
                  for(top in 0 until h step 128){
                    val rows=minOf(128,h-top)
                    val bytes=ByteArray(8+rows*w/8)
                    byteArrayOf(29,118,48,0,(w/8).toByte(),0,rows.toByte(),0).copyInto(bytes)
                    val pixels=IntArray(w*rows)
                    bmp.getPixels(pixels,0,w,0,top,w,rows)
                    pixels.forEachIndexed{j,c->
                      if(Color.red(c)*3+Color.green(c)*6+Color.blue(c)<1650){
                        val k=8+j/8
                        bytes[k]=(bytes[k].toInt() or (128 shr (j%8))).toByte()
                      }
                    }
                    write(bytes)
                  }
                }finally{bmp.recycle()}
              }
              write(byteArrayOf(10,10,10,29,86,65,3))
            }
          }
        }finally{temp.delete()}
        promise.resolve(true)
      }catch(e:Exception){promise.reject("PRINT_FAILED","Check the physical ticket before retrying. Reconnect or select another printer.",e)}
    }}
    if(prefs.getBoolean("silent",false))run.run()
    else UiThreadUtil.runOnUiThread{
      val a=ctx.currentActivity
      if(a==null){promise.resolve(true);return@runOnUiThread}
      AlertDialog.Builder(a).setTitle("Print on "+address+"?").setPositiveButton("Print"){_,_->run.run()}
        .setNegativeButton("Cancel"){_,_->promise.resolve(true)}.setOnCancelListener{promise.resolve(true)}.show()
    }
  }
  override fun invalidate(){worker.shutdownNow();super.invalidate()}
}
