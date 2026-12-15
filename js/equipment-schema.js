export const EQUIPMENT_SCHEMA = {
  "version": 2,
  "types": [
    {
      "id": "may_phat_dien",
      "title": "Máy phát điện",
      "fields": [
        {
          "key": "hang_san_xuat",
          "label": "Hãng sản xuất",
          "group": "type"
        },
        {
          "key": "model",
          "label": "Model",
          "group": "type"
        },
        {
          "key": "serial",
          "label": "Serial",
          "group": "tech"
        },
        {
          "key": "xuat_xu",
          "label": "Xuất xứ",
          "group": "type"
        },
        {
          "key": "nam_san_xuat",
          "label": "Năm sản xuất",
          "group": "tech"
        },
        {
          "key": "loai_nhien_lieu",
          "label": "Loại nhiên liệu",
          "group": "type"
        },
        {
          "key": "dung_tich_binh_nhien_lieu",
          "label": "Dung tích bình nhiên liệu",
          "group": "tech"
        },
        {
          "key": "loai_nhot",
          "label": "Loại nhớt",
          "group": "type"
        },
        {
          "key": "so_pha",
          "label": "Số pha",
          "group": "tech"
        },
        {
          "key": "cong_suat_danh_dinh_kva",
          "label": "Công suất danh định (kVA)",
          "group": "tech"
        },
        {
          "key": "dinh_muc_nhien_lieu",
          "label": "Định mức nhiên liệu",
          "group": "tech"
        },
        {
          "key": "dinh_muc_nhot",
          "label": "Định mức nhớt",
          "group": "tech"
        },
        {
          "key": "loai_may",
          "label": "Loại máy",
          "group": "type"
        },
        {
          "key": "chu_ky_thay_nhot",
          "label": "Chu kỳ thay nhớt",
          "group": "tech"
        },
        {
          "key": "ngay_thay_nhot_gan_nhat",
          "label": "Ngày thay nhớt gần nhất",
          "group": "tech"
        },
        {
          "key": "hang_san_xuat_dong_co",
          "label": "Hãng sản xuất động cơ",
          "group": "type"
        },
        {
          "key": "hang_san_xuat_dau_phat",
          "label": "Hãng sản xuất đầu phát",
          "group": "type"
        },
        {
          "key": "trang_bi_sac_accu_ngoai",
          "label": "Trang bị sạc accu ngoài",
          "group": "tech"
        },
        {
          "key": "kieu_khoi_dong",
          "label": "Kiểu khởi động",
          "group": "type"
        },
        {
          "key": "so_gio_da_chay",
          "label": "Số giờ đã chạy",
          "group": "tech"
        },
        {
          "key": "chung_loai_ac_quy_de",
          "label": "Chủng loại ắc quy đề",
          "group": "type"
        },
        {
          "key": "so_luong_binh_accu_de",
          "label": "Số lượng bình accu đề",
          "group": "tech"
        },
        {
          "key": "dung_luong_binh_ac_quy_de",
          "label": "Dung lượng bình ắc quy đề",
          "group": "tech"
        },
        {
          "key": "dien_ap_binh_ac_quy_de",
          "label": "Điện áp bình ắc quy đề",
          "group": "tech"
        },
        {
          "key": "dung_tich_nhot",
          "label": "Dung tích nhớt",
          "group": "tech"
        },
        {
          "key": "chu_ky_thay_nho_theo_gio_chay",
          "label": "Chu kỳ thay nhớ theo giờ chạy",
          "group": "tech"
        },
        {
          "key": "dong_tai_dap_ung_hien_tai",
          "label": "Dòng tải đáp ứng hiện tại",
          "group": "tech"
        }
      ]
    },
    {
      "id": "may_nan",
      "title": "Máy nắn",
      "fields": [
        {
          "key": "hang_san_xuat",
          "label": "Hãng sản xuất",
          "group": "type"
        },
        {
          "key": "model",
          "label": "Model",
          "group": "type"
        },
        {
          "key": "serial",
          "label": "Serial",
          "group": "tech"
        },
        {
          "key": "dong_tai",
          "label": "Dòng tải",
          "group": "tech"
        },
        {
          "key": "dong_dc_max_tu_nguon",
          "label": "Dòng DC max tủ nguồn",
          "group": "tech"
        },
        {
          "key": "cong_suat_toi_da",
          "label": "Công suất tối đa",
          "group": "tech"
        },
        {
          "key": "dien_ap_nap_noi",
          "label": "Điện áp nạp nổi",
          "group": "tech"
        },
        {
          "key": "xuat_xu",
          "label": "Xuất xứ",
          "group": "type"
        },
        {
          "key": "nam_san_xuat",
          "label": "Năm sản xuất",
          "group": "tech"
        },
        {
          "key": "chung_loai_module_dieu_khien",
          "label": "Chủng loại module điều khiển",
          "group": "type"
        },
        {
          "key": "serial_module_dieu_khien",
          "label": "Serial module điều khiển",
          "group": "tech"
        },
        {
          "key": "the_tai_san_module_dieu_khien",
          "label": "Thẻ tài sản module điều khiển",
          "group": "tech"
        },
        {
          "key": "chung_loai_module_nan",
          "label": "Chủng loại module nắn",
          "group": "type"
        },
        {
          "key": "cong_suat_module_nan",
          "label": "Công suất module nắn",
          "group": "tech"
        },
        {
          "key": "tong_so_module_nan_co_the_lap_toi_da",
          "label": "Tổng số module nắn có thể lắp tối đa",
          "group": "tech"
        },
        {
          "key": "tong_so_module_nan_hien_co",
          "label": "Tổng số module nắn hiện có",
          "group": "tech"
        },
        {
          "key": "snmp",
          "label": "SNMP",
          "group": "tech"
        },
        {
          "key": "snmp_ip",
          "label": "SNMP IP",
          "group": "tech"
        },
        {
          "key": "snmp_community",
          "label": "SNMP_Community",
          "group": "tech"
        }
      ]
    },
    {
      "id": "dieu_hoa",
      "title": "Điều hòa",
      "fields": [
        {
          "key": "hang_san_xuat",
          "label": "Hãng sản xuất",
          "group": "type"
        },
        {
          "key": "model",
          "label": "Model",
          "group": "type"
        },
        {
          "key": "serial",
          "label": "Serial",
          "group": "tech"
        },
        {
          "key": "nam_san_xuat",
          "label": "Năm sản xuất",
          "group": "tech"
        },
        {
          "key": "xuat_xu",
          "label": "Xuất xứ",
          "group": "type"
        },
        {
          "key": "cong_suat_lanh_btu",
          "label": "Công suất lạnh (BTU)",
          "group": "tech"
        },
        {
          "key": "cong_nghe_thong_thuong_chinh_xac_treo_tuong_thoi",
          "label": "Công nghệ (Thông thường/ Inverter)",
          "group": "tech"
        },
        {
          "key": "loai_ga",
          "label": "Loại ga",
          "group": "type"
        },
        {
          "key": "serial_dan_lanh",
          "label": "Serial dàn lạnh",
          "group": "tech"
        },
        {
          "key": "serial_dan_nong",
          "label": "Serial dàn nóng",
          "group": "tech"
        },
        {
          "key": "chung_loai_thiet_bi",
          "label": "Chủng loại thiết bị",
          "group": "type"
        },
        {
          "key": "kieu_lap_dat",
          "label": "Kiểu lắp đặt",
          "group": "type"
        },
        {
          "key": "dong_tai_hien_huu",
          "label": "Dòng tải hiện hữu",
          "group": "tech"
        }
      ]
    },
    {
      "id": "binh_acquy",
      "title": "Bình acquy",
      "fields": [
        {
          "key": "hang_san_xuat",
          "label": "Hãng sản xuất",
          "group": "type"
        },
        {
          "key": "model",
          "label": "Model",
          "group": "type"
        },
        {
          "key": "serial",
          "label": "Serial",
          "group": "tech"
        },
        {
          "key": "nam_san_xuat",
          "label": "Năm sản xuất",
          "group": "tech"
        },
        {
          "key": "xuat_xu",
          "label": "Xuất xứ",
          "group": "type"
        },
        {
          "key": "chung_loai_thiet_bi",
          "label": "Chủng loại thiết bị",
          "group": "type"
        },
        {
          "key": "cong_nghe_accu",
          "label": "Công nghệ Accu",
          "group": "tech"
        },
        {
          "key": "dung_luong_binh",
          "label": "Dung lượng bình",
          "group": "tech"
        },
        {
          "key": "dien_ap_binh",
          "label": "Điện áp bình",
          "group": "tech"
        }
      ]
    },
    {
      "id": "tu_pp_ac",
      "title": "Tủ phân phối điện AC",
      "fields": [
        {
          "key": "hang_san_xuat_thiet_bi",
          "label": "Hãng sản xuất thiết bị",
          "group": "type"
        },
        {
          "key": "tri_so_mcb_tong",
          "label": "Trị số MCB tổng",
          "group": "tech"
        },
        {
          "key": "dong_tai_danh_dinh_a",
          "label": "Dòng tải danh định (A)",
          "group": "tech"
        },
        {
          "key": "dong_tai_tieu_thu_hien_tai_a",
          "label": "Dòng tải tiêu thụ hiện tại (A)",
          "group": "tech"
        },
        {
          "key": "so_pha",
          "label": "Số pha",
          "group": "tech"
        },
        {
          "key": "so_aptomat_con_trong_a",
          "label": "Số aptomat còn trống (A)",
          "group": "tech"
        },
        {
          "key": "dong_tai_thuc_te_pha_1",
          "label": "Dòng tải thực tế pha 1",
          "group": "tech"
        },
        {
          "key": "dien_ap_thuc_te_pha_1",
          "label": "Điện áp thực tế pha 1",
          "group": "tech"
        },
        {
          "key": "dong_tai_thuc_te_pha_2",
          "label": "Dòng tải thực tế pha 2",
          "group": "tech"
        },
        {
          "key": "dien_ap_thuc_te_pha_2",
          "label": "Điện áp thực tế  pha 2",
          "group": "tech"
        },
        {
          "key": "dong_tai_thuc_te_pha_3",
          "label": "Dòng tải thực tế  pha 3",
          "group": "tech"
        },
        {
          "key": "dien_ap_thuc_te_pha_3",
          "label": "Điện áp thực tế  pha 3",
          "group": "tech"
        },
        {
          "key": "dien_ap_day_trung_tinh",
          "label": "Điện áp dây trung tính",
          "group": "tech"
        }
      ]
    },
    {
      "id": "thiet_bi_chuyen_doi",
      "title": "Thiết bị chuyển đổi",
      "fields": [
        {
          "key": "hang_san_xuat",
          "label": "Hãng sản xuất",
          "group": "type"
        },
        {
          "key": "model",
          "label": "Model",
          "group": "type"
        },
        {
          "key": "serial",
          "label": "Serial",
          "group": "tech"
        },
        {
          "key": "cong_suat_ats_a",
          "label": "Công suất ATS (A)",
          "group": "tech"
        },
        {
          "key": "cong_suat_cau_dao_dao_chieu_a",
          "label": "Công suất cầu dao đảo chiều (A)",
          "group": "tech"
        },
        {
          "key": "xuat_xu",
          "label": "Xuất xứ",
          "group": "type"
        },
        {
          "key": "nam_san_xuat",
          "label": "Năm sản xuất",
          "group": "tech"
        },
        {
          "key": "chung_loai_thiet_bi",
          "label": "Chủng loại thiết bị",
          "group": "type"
        },
        {
          "key": "chung_loai_khoi_dong_tu_ra_dien_luoi",
          "label": "Chủng loại khởi động từ ra điện lưới",
          "group": "type"
        },
        {
          "key": "so_luong_khoi_dong_tu_ra_may_phat_dien",
          "label": "Dòng định mức khởi động từ (A)",
          "group": "tech"
        }
      ]
    },
    {
      "id": "thiet_bi_cat_loc_set",
      "title": "Thiết bị cắt lọc sét",
      "fields": [
        {
          "key": "hang_san_xuat_thiet_bi",
          "label": "Hãng sản xuất thiết bị",
          "group": "type"
        },
        {
          "key": "model",
          "label": "Model",
          "group": "type"
        },
        {
          "key": "serial",
          "label": "Serial",
          "group": "tech"
        },
        {
          "key": "so_pha",
          "label": "Số pha",
          "group": "tech"
        },
        {
          "key": "nam_san_xuat",
          "label": "Năm sản xuất",
          "group": "tech"
        },
        {
          "key": "xuat_xu",
          "label": "Xuất xứ",
          "group": "type"
        },
        {
          "key": "loai_mov_su_dung",
          "label": "Loại MOV sử dụng",
          "group": "type"
        },
        {
          "key": "chung_loai_thiet_bi",
          "label": "Chủng loại thiết bị",
          "group": "type"
        },
        {
          "key": "dong_tai_dinh_muc",
          "label": "Dòng tải định mức",
          "group": "tech"
        }
      ]
    },
    {
      "id": "he_thong_pin_mat_troi",
      "title": "Pin mặt trời",
      "fields": [
        {
          "key": "ma_dan_pin_mat_troi",
          "label": "Mã dàn pin mặt trời",
          "group": "tech"
        },
        {
          "key": "ten_dan_pin_mat_troi",
          "label": "Tên dàn pin mặt trời",
          "group": "tech"
        },
        {
          "key": "mo_hinh_he_thong_solar",
          "label": "Mô hình hệ thống Solar",
          "group": "type"
        },
        {
          "key": "cong_suat_he_thong_solar_kwp",
          "label": "Công suất hệ thống Solar (kWp)",
          "group": "tech"
        },
        {
          "key": "loai_inverter",
          "label": "Loại Inverter",
          "group": "type"
        },
        {
          "key": "cong_suat_inventer",
          "label": "Công suất Inventer",
          "group": "tech"
        },
        {
          "key": "hang_san_xuat_inventer",
          "label": "Hãng sản xuất Inventer",
          "group": "type"
        },
        {
          "key": "so_luong_tam_pin",
          "label": "Số Lượng tấm pin",
          "group": "tech"
        },
        {
          "key": "cong_suat_cua_mot_tam_pin",
          "label": "Công suất của một tấm pin",
          "group": "tech"
        },
        {
          "key": "hang_san_xuat_pin",
          "label": "Hãng sản xuất Pin",
          "group": "type"
        },
        {
          "key": "ip_thiet_bi",
          "label": "IP thiết bị",
          "group": "tech"
        }
      ]
    },
    {
      "id": "binh_chua_chay",
      "title": "Bình chữa cháy",
      "fields": [
        {
          "key": "nha_san_xuat",
          "label": "Nhà sản xuất",
          "group": "type"
        },
        {
          "key": "nam_san_xuat",
          "label": "Năm sản xuất",
          "group": "tech"
        },
        {
          "key": "han_dung",
          "label": "Hạn dùng",
          "group": "tech"
        },
        {
          "key": "loai_binh_chua_chay",
          "label": "Loại bình chữa cháy",
          "group": "type"
        },
        {
          "key": "so_kg_khi_xuat_xuong",
          "label": "SỐ KG khi xuất xưởng",
          "group": "tech"
        },
        {
          "key": "so_kg_sau_khi_can",
          "label": "Số KG sau khi cân",
          "group": "tech"
        }
      ]
    },
    {
      "id": "he_thong_bao_chay",
      "title": "Hệ thống báo cháy",
      "fields": [
        {
          "key": "hang_san_xuat",
          "label": "Hãng sản xuất",
          "group": "type"
        },
        {
          "key": "loai_thiet_bi",
          "label": "Loại thiết bị",
          "group": "type"
        },
        {
          "key": "model",
          "label": "Model",
          "group": "type"
        },
        {
          "key": "ma_thiet_bi_ip",
          "label": "Mã thiết bị/IP",
          "group": "tech"
        },
        {
          "key": "serial",
          "label": "Serial",
          "group": "tech"
        },
        {
          "key": "han_dung",
          "label": "Hạn dùng",
          "group": "tech"
        },
        {
          "key": "nam_san_xuat",
          "label": "Năm sản xuất",
          "group": "tech"
        },
        {
          "key": "xuat_xu",
          "label": "Xuất xứ",
          "group": "type"
        },
        {
          "key": "so_dau_ra_canh_bao",
          "label": "Số đầu ra cảnh báo",
          "group": "tech"
        },
        {
          "key": "so_dau_cam_bien_nhiet",
          "label": "Số đầu cảm biến nhiệt",
          "group": "tech"
        },
        {
          "key": "so_dau_cam_bien_khoi",
          "label": "Số đầu cảm biến khói",
          "group": "tech"
        },
        {
          "key": "tin_hieu_canh_bao_hien_tai",
          "label": "Tín hiệu cảnh báo hiện tại",
          "group": "tech"
        }
      ]
    },
    {
      "id": "tu_pp_dc",
      "title": "Tủ điện phân phối DC",
      "fields": [
        {
          "key": "hang_san_xuat_thiet_bi",
          "label": "Hãng sản xuất thiết bị",
          "group": "type"
        },
        {
          "key": "tri_so_mcb_tong",
          "label": "Trị số MCB tổng",
          "group": "tech"
        },
        {
          "key": "dong_tai_a",
          "label": "Dòng tải (A)",
          "group": "tech"
        },
        {
          "key": "dong_tai_cua_tai_phu_1",
          "label": "Dòng tải của Tải phụ 1",
          "group": "tech"
        },
        {
          "key": "dong_tai_cua_tai_phu_2",
          "label": "Dòng tải của Tải phụ 2",
          "group": "tech"
        },
        {
          "key": "dong_tai_cua_tai_phu_3",
          "label": "Dòng tải của Tải phụ 3",
          "group": "tech"
        },
        {
          "key": "dong_tai_cua_tai_phu_4",
          "label": "Dòng tải của Tải phụ 4",
          "group": "tech"
        },
        {
          "key": "dong_tai_cua_tai_phu_5",
          "label": "Dòng tải của Tải phụ 5",
          "group": "tech"
        },
        {
          "key": "dong_tai_cua_tai_phu_6",
          "label": "Dòng tải của Tải phụ 6",
          "group": "tech"
        },
        {
          "key": "dong_tai_cua_tai_phu_7",
          "label": "Dòng tải của Tải phụ 7",
          "group": "tech"
        },
        {
          "key": "dong_tai_cua_tai_phu_8",
          "label": "Dòng tải của Tải phụ 8",
          "group": "tech"
        },
        {
          "key": "so_aptomat_con_trong",
          "label": "Số aptomat còn trống",
          "group": "tech"
        }
      ]
    },
    {
      "id": "he_thong_giam_sat",
      "title": "Hệ thống giám sát",
      "fields": [
        {
          "key": "hang_san_xuat",
          "label": "Hãng sản xuất",
          "group": "type"
        },
        {
          "key": "model",
          "label": "Model",
          "group": "type"
        },
        {
          "key": "ma_thiet_bi_ip",
          "label": "Mã thiết bị/IP",
          "group": "tech"
        },
        {
          "key": "serial",
          "label": "Serial",
          "group": "tech"
        },
        {
          "key": "nam_san_xuat",
          "label": "Năm sản xuất",
          "group": "tech"
        },
        {
          "key": "xuat_xu",
          "label": "Xuất xứ",
          "group": "type"
        },
        {
          "key": "hang_san_xuat_thiet_bi",
          "label": "Hãng sản xuất thiết bị",
          "group": "type"
        },
        {
          "key": "chuc_nang_giam_sat_bang_hinh_anh",
          "label": "Chức năng giám sát bằng hình ảnh",
          "group": "tech"
        },
        {
          "key": "so_camera",
          "label": "Số camera",
          "group": "tech"
        },
        {
          "key": "chuc_nang_giam_sat_moi_truong",
          "label": "Chức năng giám sát môi trường",
          "group": "tech"
        },
        {
          "key": "chuc_nang_giam_sat_nhiet_do_ac_quy",
          "label": "Chức năng giám sát nhiệt độ ắc quy",
          "group": "tech"
        },
        {
          "key": "chuc_nang_dieu_khien",
          "label": "Chức năng điều khiển",
          "group": "tech"
        },
        {
          "key": "cam_bien_mo_cua",
          "label": "Cảm biến mở cửa",
          "group": "tech"
        },
        {
          "key": "cam_bien_nhiet_do",
          "label": "Cảm biến nhiệt độ",
          "group": "tech"
        }
      ]
    },
    {
      "id": "cot_anten",
      "title": "Cột anten",
      "fields": [
        {
          "key": "loai_cot",
          "label": "Loại cột",
          "group": "type",
          "options": [
            { "value": "Tự đứng", "label": "Tự đứng" },
            { "value": "Dây co", "label": "Dây co" },
            { "value": "Monopole", "label": "Monopole" },
            { "value": "Trên mái nhà", "label": "Trên mái nhà" },
            { "value": "Cột sắt", "label": "Cột sắt" },
            { "value": "Bê tông", "label": "Bê tông" },
            { "value": "KC", "label": "KC" }
          ]
        },
        {
          "key": "so_mat_day_co",
          "label": "Số mặt dây co",
          "group": "type",
          "showWhen": { "key": "loai_cot", "value": "Dây co" },
          "options": [
            { "value": "3", "label": "3 mặt" },
            { "value": "4", "label": "4 mặt" }
          ]
        },
        {
          "key": "so_huu",
          "label": "Sở hữu",
          "group": "type",
          "options": [
            { "value": "20", "label": "20 — VNPT không chung cột antenna với nhà mạng khác" },
            { "value": "21", "label": "21 — VNPT cho Mobifone thuê cột antenna" },
            { "value": "22", "label": "22 — VNPT cho Viettel thuê cột antenna" },
            { "value": "23", "label": "23 — VNPT cho Gtel thuê cột antenna" },
            { "value": "24", "label": "24 — VNPT cho Vietnamobile thuê cột antenna" },
            { "value": "25", "label": "25 — Mobifone cho VNPT thuê cột antenna" },
            { "value": "26", "label": "26 — Viettel cho VNPT thuê cột antenna" },
            { "value": "27", "label": "27 — Gtel cho VNPT thuê cột antenna" },
            { "value": "28", "label": "28 — Vietnamobile cho VNPT thuê cột antenna" },
            { "value": "29", "label": "29 — VNPT thuê cột antenna của đơn vị xã hội hóa" },
            { "value": "10", "label": "10 — VNPT không chung nhà trạm với nhà mạng khác" }
          ]
        },
        {
          "key": "do_cao",
          "label": "Độ cao (m)",
          "group": "tech"
        },
        {
          "key": "ma",
          "label": "Mã",
          "group": "tech"
        },
        {
          "key": "ngay_su_dung",
          "label": "Ngày sử dụng",
          "group": "tech"
        },
        {
          "key": "ghi_chu",
          "label": "Ghi chú",
          "group": "tech",
          "multiline": true
        }
      ]
    }
  ]
};
