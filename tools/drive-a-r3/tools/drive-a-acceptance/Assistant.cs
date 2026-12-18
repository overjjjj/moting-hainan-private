using System;
using System.Linq;
using System.IO;
using System.Drawing;
using System.Windows.Forms;
using System.Security.Cryptography;
using System.Collections.Generic;

namespace Hainan {
static partial class Acceptance {
    const string R3Name="Motor-V3.0.1-Hainan-R3.exe";
    const string R3Hash="6DC9831E94131BDDF619F404B7A47B770FC82FA47B6BED7F79133A433725C3F3";
    static IEnumerable<Control> Children(Control parent){
        foreach(Control child in parent.Controls){
            yield return child;
            foreach(var nested in Children(child))yield return nested;
        }
    }
    [STAThread] static void Main(){
        try{
            string original=Path.Combine(Folder,"app",R3Name);
            using(var sha=SHA256.Create())
            using(var input=File.OpenRead(original))
                Require(BitConverter.ToString(sha.ComputeHash(input)).Replace("-","")==R3Hash,"请使用配套海南 R3 原程序。");
            Application.Idle+=Install;
            AppDomain.CurrentDomain.ExecuteAssembly(original,new[]{"--original","--direct"});
        }catch(Exception e){
            MessageBox.Show(e.GetBaseException().Message,"A 厂调试助手",MessageBoxButtons.OK,MessageBoxIcon.Error);
        }
    }
    static void Install(object sender,EventArgs e){
        var owner=Application.OpenForms.Cast<Form>().FirstOrDefault(f=>f.Visible&&f.Text.Contains("变频器调试助手"));
        if(owner==null)return;
        var all=Children(owner).ToList();
        var old=all.OfType<Button>().FirstOrDefault(c=>c.Text.Trim()=="电机配置");
        var vendor=all.OfType<ComboBox>().FirstOrDefault(c=>c.Text.Contains("厂变频器"));
        if(old==null || vendor==null)return;
        Application.Idle-=Install;
        // Keep the original C vendor button intact. The new control belongs to the same R3 form.
        var tab=new Button{Text="交货验收",FlatStyle=FlatStyle.Flat,BackColor=Color.FromArgb(76,229,193),
            ForeColor=Color.FromArgb(10,32,52),Font=old.Font,Bounds=old.Bounds,Anchor=old.Anchor,Cursor=Cursors.Hand};
        tab.FlatAppearance.BorderSize=0;
        old.Parent.Controls.Add(tab);
        Action refresh=delegate{
            tab.Visible=vendor.Text.TrimStart().StartsWith("A");
            if(tab.Visible){tab.Bounds=old.Bounds;tab.BringToFront();}
        };
        old.LocationChanged+=delegate{refresh();};
        old.SizeChanged+=delegate{refresh();};
        vendor.SelectedIndexChanged+=delegate{refresh();};
        refresh();
        tab.Click+=delegate{
            if(!vendor.Text.TrimStart().StartsWith("A"))return;
            using(var page=new DeliveryWindow())page.ShowDialog(owner);
        };
        owner.BeginInvoke((Action)delegate{if(tab.Visible&&owner.Enabled)tab.PerformClick();});
    }
}
}
