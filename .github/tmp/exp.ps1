Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public class W {
 public delegate bool E(IntPtr h, IntPtr l);
 [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr p, E e, IntPtr l);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern IntPtr FindWindowEx(IntPtr p, IntPtr a, string c, string t);
 [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
 [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
 [DllImport("user32.dll")] public static extern int SetWindowLong(IntPtr h, int i, int v);
 [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr h);
 [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x,int y,int w,int c,uint f);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
 public struct R { public int a,b,c,d; }
 public static void Dump(IntPtr t){ EnumChildWindows(t,(h,l)=>{var s=new StringBuilder(99);GetClassName(h,s,99);R r;GetWindowRect(h,out r);
  Console.WriteLine("WIN {0} <{1} {2} style={3:X} ex={4:X} {5},{6},{7},{8}",h,GetParent(h),s,GetWindowLong(h,-16),GetWindowLong(h,-20),r.a,r.b,r.c,r.d);return true;},IntPtr.Zero);}
}
"@
for ($i=0;$i -lt 200;$i++){ $t=[W]::FindWindow("OrbitWindow",[NullString]::Value); if($t -ne [IntPtr]::Zero){$v=[W]::FindWindowEx($t,0,"OrbitVideo",[NullString]::Value); if($v -ne [IntPtr]::Zero){break}}; Start-Sleep -Milliseconds 100 }
Start-Sleep 2
$s=[W]::GetWindowLong($v,-16)
[void][W]::SetWindowLong($v,-16,$s -band (-bnot 0x04000000))
[void][W]::SetWindowPos($v,0,0,0,0,0,0x37)
for($i=0;$i -lt 5;$i++){ Start-Sleep 5; "--- $i"; [W]::Dump($t) }
